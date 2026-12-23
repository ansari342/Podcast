"""Build the edited episode from edl.json.

Usage:  tools/venv/bin/python edit/build.py [--plan-only] [--preview SECONDS] [--limit-sections a,b]

Everything is on the timeline of 'Everyone - Episode video' (the 'ep' clock).
"""
import argparse, concurrent.futures as cf, hashlib, json, math, os, re, subprocess, sys, wave
import numpy as np
from PIL import Image, ImageDraw, ImageFont

PROJ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCR = os.environ.get("EP_SCRATCH", os.path.join(os.path.dirname(os.path.abspath(__file__)), "work"))
FF = os.path.join(PROJ, "tools/bin/ffmpeg")
SRC = os.path.join(SCR, "src")
WORK = os.path.join(SCR, "build")
OUT = os.path.join(PROJ, "output")
FPS = 30
W, H = 1920, 1080
BG = (17, 18, 20)
ORANGE = (240, 138, 93)
NAMES = {"ahsan": "Ahsan", "ahmad": "Ahmad", "omar": "Omar Ilyas"}
def _cfg():
    p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "episode.json")
    return json.load(open(p)) if os.path.exists(p) else {}


CFG = _cfg()                                  # per-episode settings (edit/episode.json); defaults = Episode 1
PEOPLE = CFG.get("people", ["ahsan", "ahmad", "omar"])   # left-to-right order in multi-person shots
HAS_OMAR = "omar" in PEOPLE
EPNAME = CFG.get("name", "Episode 1")
OMAR_MIC_START = CFG.get("omar_mic_start", 868.32)
OMAR_JOINED = CFG.get("omar_joined", 130.0)
# Episode 1 only: Omar joined mid-call (call audio first, own mic/camera from 14:28 as "part 2" files, a tile in the
# app layout). From Ep 4 Omar is a regular participant: omar_mic_start 0 in episode.json turns all of that off.
OMAR_LEGACY = HAS_OMAR and OMAR_MIC_START > 0
TRACK = {p: ("omar2" if p == "omar" and OMAR_LEGACY else p) for p in PEOPLE}   # a16/<name>.wav, src/cam_<name>.mp4
MARKERS = CFG.get("markers", "Episode 1 - markers.json")
MICS = CFG.get("mics", {"ahsan": "Episode 1 - Ahsan - Mic (cleaned).wav", "ahmad": "Episode 1 - Ahmad - Mic (cleaned).wav",
                        "omar": "Episode 1 - OMAR - Mic (cleaned) (part 2).wav"})
MIC_OFF = CFG.get("mic_off")                  # constant offsets (None = Episode 1's measured jumps)

# ---- sync (measured by audio cross-correlation; see sync_curves.json) -----------------------
AHSAN_MIC_OFF = MIC_OFF["ahsan"] if MIC_OFF else 0.12                          # ahsan_mic_time = ep - 0.12


def cam_ahsan_off(ep):                        # ahsan_mic = cam + off  (camera dropped frames twice)
    if "cam_off" in CFG:
        return CFG["cam_off"]["ahsan"]
    return -0.06 if ep < 1365.5 else (-0.43 if ep < 2026.5 else -0.51)


CAM_AHMAD_OFF = CFG.get("cam_off", {}).get("ahmad", -0.23)
CAM_OMAR_OFF = CFG.get("cam_off", {}).get("omar", -0.01)
CAM_OFF = {p: CFG.get("cam_off", {}).get(p, {"ahmad": -0.23, "omar": -0.01}.get(p, 0.0)) for p in PEOPLE}
AHSAN_FLIP = CFG.get("ahsan_flip", True)
OMAR_TILE = None                              # (x, y, w, h) of Omar's tile in the 3-up composite; set in main()
OMAR_STRIP = (1544, 725, 360, 339)            # Omar's thumbnail in the app's game layout (side strip)
GAME_LAYOUT = tuple(CFG.get("game_layout", (395.0, 868.3)))
FACE_CY = CFG.get("face_cy", {})        # median face-centre height (0..1) per person: crops 4:3 cameras around the face                 # the app showed the game layout (Thermostat) during this span


def load_json(p):
    return json.load(open(p))


# A variant (e.g. a style-guide test copy) uses its own edit list and output names; pieces are shared.
EDL = load_json(os.path.join(PROJ, os.environ.get("EP_EDL", "edit/edl.json")))
VARIANT = os.environ.get("EP_VARIANT", "")          # e.g. " (style guide test)"
VSUF = "_" + "".join(c for c in VARIANT if c.isalnum()) if VARIANT else ""
CURVES = load_json(os.path.join(SCR, "sync_curves.json"))


def range_offset(key, a, b, default):
    pts = [(T + o, o) for T, o, c in CURVES[key] if c > 0.35]
    near = [o for t, o in pts if a - 20 <= t <= b + 20]
    if near:
        return float(np.median(near))
    if pts:
        mid = (a + b) / 2
        return min(pts, key=lambda p: abs(p[0] - mid))[1]
    return default


# ---- activity ---------------------------------------------------------------------------------
WORDS = load_json(os.path.join(PROJ, "transcripts/words.json"))["words"]
STEP = 0.1
NSTEP = int(CFG.get("length", 2700) / STEP)

FILLER = {"um", "uh", "uhh", "umm", "hmm", "mm", "mhm", "yeah", "yep", "yes", "ok", "okay", "so", "like", "oh", "ah",
          "wait", "right", "i", "i'm", "my", "and", "but", "well", "no", "the", "a", "you", "know"}
OVERLAP_LOSE = []      # (who, from, to): the person muted where two people talk at once


def overlap_winners(act):
    """Where two people talk at once, keep the one actually saying something and mute the other (filler,
    false starts, rambling). Content = distinct non-filler words in the speaker's own utterance around the
    overlap. Ties are left to the floor-based ducker."""
    OVERLAP_LOSE.clear()
    mutes = EDL.get("mute", [])
    def muted(p, t):
        return any(m.get("who") == p and m["from"] <= t <= m["to"] for m in mutes)
    talk = {k: act[k].copy() for k in PEOPLE}
    for m in mutes:
        if m.get("who") in talk:
            talk[m["who"]][int(m["from"] / STEP): int(m["to"] / STEP) + 1] = False
    both = sum(talk[k].astype(int) for k in PEOPLE) >= 2
    idx = np.flatnonzero(np.diff(np.concatenate([[0], both.astype(int), [0]])))
    for s, e in zip(idx[::2], idx[1::2]):
        if (e - s) * STEP < 0.3:
            continue
        r0, r1 = s * STEP, e * STEP
        who = [k for k in PEOPLE if talk[k][s:e].any()]
        score, span = {}, {}
        for k in who:
            own = sorted([w for w in WORDS if w["speaker"].rstrip("*").lower() == k and not muted(k, w["start"])],
                         key=lambda w: w["start"])
            # the whole utterance this overlap sits in (words chained with gaps < 0.7 s)
            hit = [j for j, w in enumerate(own) if w["start"] < r1 + 0.3 and w["end"] > r0 - 0.3]
            if hit:
                j0, j1 = hit[0], hit[-1]
                while j0 > 0 and own[j0]["start"] - own[j0 - 1]["end"] < 0.7:
                    j0 -= 1
                while j1 < len(own) - 1 and own[j1 + 1]["start"] - own[j1]["end"] < 0.7:
                    j1 += 1
                ws = own[j0:j1 + 1]
            else:
                ws = []
            toks = [(w.get("word") or w.get("text", "")).strip().lower().strip(".,!?\"'") for w in ws]
            content = {t for t in toks if t and t not in FILLER}
            rep = len(toks) - len(set(toks))           # "so so", "you should search you should search"
            score[k] = len(content) - 0.5 * rep
            low = len(content) <= 1      # filler / false start / repeating
            span.setdefault("_low", {})[k] = low
            span[k] = (min([w["start"] for w in ws] + [r0]), max([w["end"] for w in ws] + [r1]))
        low = span.pop("_low", {})
        if len(score) < 2:
            continue
        # hand-off, not talk-over: one person is finishing as the other starts (short overlap at the edges)
        if r1 - r0 <= 0.8 and len(span) == 2:
            (ka, (sa, ea)), (kb, (sb, eb)) = span.items()
            if min(ea, eb) <= r1 + 0.3 and max(sa, sb) >= r0 - 0.3:
                continue
        ranked = sorted(score, key=score.get, reverse=True)
        if score[ranked[0]] - score[ranked[1]] < 1.5 or low.get(ranked[0]):
            continue
        for k in ranked[1:]:
            if not low.get(k):        # both are saying something real -> keep both (funny crosstalk stays)
                continue
            a_, b_ = max(span[k][0], r0 - 0.8), min(span[k][1], r1 + 0.8)
            OVERLAP_LOSE.append((k, a_, b_, ranked[0]))
    return OVERLAP_LOSE


DUCK = {}


def compute_duck(act):
    dcfg = EDL.get("duck", {"db": -12, "window": 2.0, "floor_share": 0.65, "min_turn": 2.5})
    wn = int(dcfg["window"] / STEP)
    talk = {k: np.convolve(act[k].astype(float), np.ones(3), "same") > 0 for k in PEOPLE}   # bridge tiny gaps
    for m in EDL.get("mute", []):      # a muted voice never holds the floor
        if m.get("who") in talk:
            talk[m["who"]][int(m["from"] / STEP): int(m["to"] / STEP) + 1] = False
    csum = {k: np.concatenate([[0], np.cumsum(talk[k])]) for k in PEOPLE}
    run = {}
    for k in PEOPLE:   # length of the continuous turn each step belongs to
        r = np.zeros(NSTEP)
        idx = np.flatnonzero(np.diff(np.concatenate([[0], talk[k].astype(int), [0]])))
        for s, e in zip(idx[::2], idx[1::2]):
            r[s:e] = (e - s) * STEP
        run[k] = r
    duck_on = {k: np.zeros(NSTEP, bool) for k in PEOPLE}
    ii = np.arange(NSTEP)
    lo, hi = np.clip(ii - wn, 0, NSTEP), np.clip(ii + wn, 0, NSTEP)
    win = {k: csum[k][hi] - csum[k][lo] for k in PEOPLE}
    tot = sum(win.values()) + 1e-9
    # utterances that actually say something (>= 3 distinct non-filler words) are never floor-ducked:
    # only backchannel / filler gets pulled under the person who has the floor. Real lines that clash are
    # settled by overlap_winners().
    content = {k: np.zeros(NSTEP, bool) for k in PEOPLE}
    for k in PEOPLE:
        ws = sorted([w for w in WORDS if w["speaker"].rstrip("*").lower() == k], key=lambda w: w["start"])
        grp = []
        for w in ws + [None]:
            if w is not None and grp and w["start"] - grp[-1]["end"] < 0.7:
                grp.append(w)
                continue
            if grp:
                toks = {(x.get("word") or x.get("text", "")).strip().lower().strip(".,!?\"'") for x in grp}
                if len(toks - FILLER - {""}) >= 2:
                    # cushion: Whisper often starts a line late / ends early - protect the first & last word
                    content[k][max(int((grp[0]["start"] - 0.6) / STEP), 0): int((grp[-1]["end"] + 0.3) / STEP) + 1] = True
            grp = [w] if w is not None else []
    for prim in PEOPLE:
        floor = talk[prim] & (win[prim] >= dcfg["floor_share"] * tot) & (run[prim] >= dcfg["min_turn"])
        for k in PEOPLE:
            if k != prim:
                duck_on[k] |= floor & talk[k] & (run[k] < run[prim]) & ~content[k]
    for k, a_, b_, win_ in OVERLAP_LOSE:
        duck_on[k][int(a_ / STEP): int(b_ / STEP) + 1] = True
        duck_on[win_][int(a_ / STEP): int(b_ / STEP) + 1] = False
    for nd in EDL.get("no_duck", []):   # hand-picked: this person must be heard here (usually because they're on screen)
        duck_on[nd["who"]][int(nd["from"] / STEP): int(nd["to"] / STEP) + 1] = False
    dg = 10 ** (dcfg["db"] / 20)
    duck_gain = {}
    for k in PEOPLE:
        d = np.convolve(duck_on[k].astype(float), np.ones(9), "same") > 0          # +-0.4 s hold (covers sync slop)
        if k in EDB:
            # full on / full off: a duck covers the person's whole utterance (voiced run on their own mic,
            # gaps < 0.25 s bridged), so the switch always lands in a pause - never mid-word, never half-volume
            v = np.convolve((EDB[k] > -45).astype(int), np.ones(5, int), "same") > 0
            idx = np.flatnonzero(np.diff(np.concatenate([[0], v.astype(int), [0]])))
            lv = EDB[k]
            dd = d.copy()
            didx = np.flatnonzero(np.diff(np.concatenate([[0], d.astype(int), [0]])))
            for a_, b_ in zip(didx[::2], didx[1::2]):
                # stretch each duck to the edges of the utterance it sits in, but never more than 1.2 s
                # (so it can't swallow the person's own next turn); if the utterance runs on, end the duck
                # at the quietest moment nearby instead
                s_ = a_
                while s_ > 0 and v[s_ - 1] and a_ - s_ < 12:
                    s_ -= 1
                if s_ > 0 and v[s_ - 1]:
                    lo_ = max(a_ - 4, 0)
                    s_ = lo_ + int(np.argmin(lv[lo_:a_ + 1]))
                e_ = b_
                while e_ < len(v) and v[e_] and e_ - b_ < 12:
                    e_ += 1
                if e_ < len(v) and v[e_]:
                    hi_ = min(b_ + 5, len(v))
                    e_ = b_ - 1 + int(np.argmin(lv[b_ - 1:hi_])) + 1
                dd[s_:e_] = True
            d = dd
            # never mute someone when nobody else is audible
            others = np.zeros(NSTEP, bool)
            for o in PEOPLE:
                if o != k and o in EDB:
                    others |= EDB[o] > -45
            d &= np.convolve(others.astype(int), np.ones(7, int), "same") > 0
            # holds / stretching never spill into a real line (only an explicit overlap loss mutes content)
            raw_on = duck_on[k].copy()
            d &= ~(content[k] & ~raw_on)
        for nd in EDL.get("no_duck", []):   # protected stretches win over holds/stretching too
            if nd["who"] == k:
                d[int(nd["from"] / STEP): int(nd["to"] / STEP) + 1] = False
        g = 1 - (1 - dg) * np.convolve(d.astype(float), np.ones(2) / 2, "same")    # short glide, inside the pause
        duck_gain[k] = g.astype(np.float32)
    print("  talk-over ducking (s):", {k: round(float((duck_gain[k] < 0.99).sum() * STEP), 1) for k in PEOPLE}, flush=True)
    DUCK.update(duck_gain)
    return duck_gain


def build_activity():
    act = {p: np.zeros(NSTEP, bool) for p in PEOPLE}
    for w in WORDS:
        sp = w["speaker"].rstrip("*").lower()
        if sp == "omar" and w["start"] < OMAR_JOINED:
            continue
        a, b = int((w["start"] - 0.1) / STEP), int((w["end"] + 0.15) / STEP) + 1
        act[sp][max(a, 0):b] = True
    return act


def wav_energy_db(path, offset, step=STEP):
    """Per-0.1s RMS dB of a 16 kHz mono wav, placed on the ep clock (ep = t + offset)."""
    w = wave.open(path)
    x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    h = int(16000 * step)
    n = len(x) // h
    db = 20 * np.log10(np.sqrt((x[: n * h].reshape(n, h) ** 2).mean(1)) + 1e-9)
    out = np.full(NSTEP, -120.0)
    k = int(round(offset / step))
    lo, hi = max(k, 0), min(k + n, NSTEP)
    out[lo:hi] = db[lo - k: hi - k]
    return out


# ---- tightening -------------------------------------------------------------------------------
def sfx_windows():
    wins = []
    for m in load_json(os.path.join(PROJ, MARKERS)):
        if m["type"] == "sound":
            t = m["t"] / 1000
            wins.append((t - 0.6, t + EDL["sfx_seconds"].get(m["label"], 1.5)))
    wins.sort()
    merged = []
    for a, b in wins:
        if merged and a <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], b)
        else:
            merged.append([a, b])
    return merged


def tighten(a, b, busy):
    i0, i1 = int(math.ceil(a / STEP)), int(b / STEP)
    sub, cur = [], a
    end_b = b
    # silence at a clip's very start/end is trimmed too (to edge_keep), otherwise two clips' edge
    # silences add up into a long pause at every cut
    ek = EDL.get("edge_keep", 0.12)
    i = i0
    while i < i1:
        if not busy[i]:
            j = i
            while j < i1 and not busy[j]:
                j += 1
            gs, ge = i * STEP, j * STEP
            g = EDL["tighten"]
            for ta, tb in EDL.get("tight_zones", []):   # instructions etc.: squeeze harder
                if ta <= gs < tb:
                    g = EDL["tighten_hard"]
            m = 0.12 if g is EDL.get("tighten_hard") else 0.3   # squeezed zones may trim right up to the edge
            if gs <= a + STEP and ge < b - STEP and ge - gs > ek + 0.05:        # leading silence
                cur = max(cur, ge - ek)
            elif ge >= b - STEP and gs > a + STEP and ge - gs > ek + 0.05:      # trailing silence
                end_b = min(end_b, gs + ek)
            elif ge - gs >= g["min_gap"] and ((gs - a > m and b - ge > m) or ge - gs > 0.6):
                # inside the clip; a long pause is cut even right next to a clip edge
                half = g["keep_gap"] / 2
                sub.append((cur, gs + half))
                cur = ge - half
            i = j
        else:
            i += 1
    sub.append((cur, end_b))
    return [(s, e) for s, e in sub if e - s > 0.15]


# ---- shot planning ----------------------------------------------------------------------------
def available(p, t):
    if p == "omar":
        return t >= OMAR_JOINED
    return True


REACT = {}
EDB = {}            # per-person mic level (dB) on the ep clock, filled in main()


def plan_shots(a, b, act, game, force_game, section_markers, section_id=None):
    i0, i1 = int(a / STEP), int(b / STEP)
    n = i1 - i0
    talk = {p: act[p][i0:i1].astype(float) for p in PEOPLE}
    if game and OMAR_LEGACY:   # during games before 14:28 Omar is only a thumbnail in the app's side strip -> never cut to him
        talk["omar"][: max(0, min(n, int((OMAR_MIC_START - a) / STEP)))] = 0
    # dominant speaker in a (-1s, +1.5s) window
    dom = []
    prev = None
    for k in range(n):
        lo, hi = max(0, k - 10), min(n, k + 15)
        sc = {p: talk[p][lo:hi].sum() for p in PEOPLE if available(p, a + k * STEP)}
        best = max(sc, key=sc.get) if sc and max(sc.values()) > 0 else prev
        dom.append(best)
        prev = best
    # segments with min length 2 s
    segs = []
    for k, d in enumerate(dom):
        if segs and segs[-1][2] == d:
            segs[-1][1] = k + 1
        else:
            segs.append([k, k + 1, d])
    changed = True
    while changed and len(segs) > 1:
        changed = False
        for idx, s in enumerate(segs):
            if (s[1] - s[0]) * STEP < 2.0:
                tgt = idx - 1 if idx > 0 else idx + 1
                t = segs[tgt]
                t[0], t[1] = min(t[0], s[0]), max(t[1], s[1])
                segs.pop(idx)
                changed = True
                break
        # re-merge equal neighbours
        m = []
        for s in segs:
            if m and m[-1][2] == s[2]:
                m[-1][1] = s[1]
            else:
                m.append(s)
        segs = m
    shots = []

    def who_talks(k0, k1, thresh=0.8):
        return [p for p in PEOPLE if talk[p][k0:k1].sum() * STEP >= thresh and available(p, a + k0 * STEP)]

    def multi(people, k0):
        people = [p for p in PEOPLE if p in people]
        t = a + k0 * STEP
        if len(people) >= 3 or (game and len(people) >= 2 and any(p == "omar" and t < OMAR_MIC_START for p in people)):
            return ("game", []) if game else ("grid", [p for p in PEOPLE if available(p, t)])
        if len(people) == 2:
            return ("two", people)
        return None

    run = []

    def flush():
        if not run:
            return
        k0, k1 = run[0][0], run[-1][1]
        # chunk the mixed run into <=10 s pieces at segment boundaries
        chunk = [run[0]]
        for s in run[1:]:
            if (s[1] - chunk[0][0]) * STEP > 10:
                emit_chunk(chunk)
                chunk = [s]
            else:
                chunk.append(s)
        emit_chunk(chunk)
        run.clear()

    def emit_chunk(chunk):
        k0, k1 = chunk[0][0], chunk[-1][1]
        ppl = who_talks(k0, k1)
        lay = multi(ppl, k0)
        if lay is None:
            d = max(PEOPLE, key=lambda p: talk[p][k0:k1].sum())
            if not available(d, a + k0 * STEP):
                d = "ahsan"
            lay = ("solo", [d])
        shots.append([k0, k1, lay[0], lay[1]])

    for s in segs:
        k0, k1, d = s
        dur = (k1 - k0) * STEP
        tot = sum(talk[p][k0:k1].sum() for p in PEOPLE) + 1e-9
        purity = talk[d][k0:k1].sum() / tot if d else 0
        if d and dur >= 6 and purity >= 0.72:
            flush()
            # long monologue: break up with a 2.5 s reaction shot every ~14 s
            k = k0
            while k1 - k > int(18 / STEP):
                shots.append([k, k + int(12 / STEP), "solo", [d]])
                k += int(12 / STEP)
                rk = int(2.5 / STEP)
                shots.append([k, k + rk, "game" if game else "grid", [] if game else [p for p in PEOPLE if available(p, a + k * STEP)]])
                k += rk
            shots.append([k, k1, "solo", [d]])
        else:
            run.append(s)
    flush()
    # game screen overrides: forced windows + 4 s after each in-game marker
    overrides = [(max(fa, a), min(fb, b)) for fa, fb in force_game if fb > a and fa < b]
    overrides += [(t, min(t + 4, b)) for t in section_markers if a <= t < b]
    timeline = [(a + s[0] * STEP, a + s[1] * STEP, s[2], s[3]) for s in shots]
    timeline[0] = (a,) + timeline[0][1:]
    timeline[-1] = timeline[-1][:1] + (b,) + timeline[-1][2:]
    for oa, ob in overrides:
        new = []
        for s, e, l, p in timeline:
            if e <= oa or s >= ob:
                new.append((s, e, l, p))
                continue
            if s < oa:
                new.append((s, oa, l, p))
            new.append((max(s, oa), min(e, ob), "game", []))
            if e > ob:
                new.append((ob, e, l, p))
        timeline = new
    # Omar has no camera of his own before 14:28 except his tile in the 3-up composite (non-game parts only)
    fixed = []
    for s, e, l, p in timeline:
        if game and "omar" in p and s < OMAR_MIC_START and l != "game":
            l, p = "game", []
        if l == "game":   # no more shared screen: a group shot of everyone available (graphics carry the game info)
            l = "grid"
            p = [q for q in PEOPLE if available(q, s) and not (game and q == "omar" and s < OMAR_MIC_START)]
        if l == "grid" and len(p) == 2:      # before Omar joins only two people exist
            l = "two"
        elif l in ("grid", "two") and len(p) == 1:
            l = "solo"
        fixed.append((s, e, l, p))
    # merge identical neighbours, then absorb slivers (<1.5 s) into the previous shot
    merged = []
    for s in fixed:
        if merged and merged[-1][2] == s[2] and merged[-1][3] == s[3]:
            merged[-1] = (merged[-1][0], s[1], s[2], s[3])
        else:
            merged.append(s)
    out = []
    for s in merged:
        if out and s[1] - s[0] < 1.5:
            out[-1] = (out[-1][0], s[1], out[-1][2], out[-1][3])
        else:
            out.append(s)
    if len(out) > 1 and out[0][1] - out[0][0] < 1.5:
        out[1] = (out[0][0],) + out[1][1:]
        out.pop(0)
    # replies must be seen: if someone off-screen answers (2+ words) during another person's shot,
    # open up to a two-shot / group shot for that moment so both are visible
    ws = [w for w in WORDS if a <= w["start"] < b]
    utts = []
    for w in ws:
        sp = w["speaker"].rstrip("*").lower()
        if game and sp == "omar" and w["start"] < OMAR_MIC_START:
            continue
        if not available(sp, w["start"]):
            continue
        if any(k == sp and a_ <= w["start"] <= b_ for k, a_, b_, _ in OVERLAP_LOSE) or \
           any(m.get("who") == sp and m["from"] <= w["start"] <= m["to"] for m in EDL.get("mute", [])):
            continue       # muted words: don't cut to someone we can't hear
        if utts and utts[-1][2] == sp and w["start"] - utts[-1][1] < 0.6:
            utts[-1][1] = w["end"]
            utts[-1][3] += 1
        else:
            utts.append([w["start"], w["end"], sp, 1])
    for u0, u1, sp, nw in utts:
        if nw < 2:
            continue
        r0, r1 = max(u0 - 0.15, a), min(u1 + 0.6, b)      # Whisper runs early: hold a bit past the last word
        new = []
        for s, e, l, p in out:
            if e <= r0 or s >= r1 or sp in p or l == "game":
                new.append((s, e, l, p))
                continue
            ppl = [q for q in PEOPLE if q in p or q == sp]
            nl = "two" if len(ppl) == 2 else "grid"
            if s < r0:
                new.append((s, r0, l, p))
            new.append((max(s, r0), min(e, r1), nl, ppl))
            if e > r1:
                new.append((r1, e, l, p))
        out = new
    # laughs / reactions must be seen too: someone off-screen who is making sound on their own mic without
    # words (laughing, groaning, "ohh") for >= 0.6 s opens the shot up to include them
    rc = EDL.get("reactions", {"db": -40, "min": 0.6, "hold": 0.5})
    for sp in PEOPLE:
        if sp not in REACT or not available(sp, a) or (game and sp == "omar" and a < OMAR_MIC_START):
            continue
        r = REACT[sp][i0:i1]
        runs, k = [], 0
        while k < n:
            if r[k]:
                k0 = k
                gap = 0
                while k < n and gap <= 3:          # bridge gaps up to 0.3 s inside a laugh
                    gap = 0 if r[k] else gap + 1
                    k += 1
                runs.append([k0, k - gap])
            else:
                k += 1
        for k0, k1 in runs:
            if r[k0:k1].sum() * STEP < rc["min"]:
                continue
            r0, r1 = a + max(k0 - 1, 0) * STEP, min(a + k1 * STEP + rc["hold"], b)
            new = []
            for s_, e_, l_, p_ in out:
                if e_ <= r0 or s_ >= r1 or sp in p_ or l_ in ("game", "lips"):
                    new.append((s_, e_, l_, p_))
                    continue
                ppl = [q for q in PEOPLE if q in p_ or q == sp]
                nl = "two" if len(ppl) == 2 else "grid"
                if s_ < r0:
                    new.append((s_, r0, l_, p_))
                new.append((max(s_, r0), min(e_, r1), nl, ppl))
                if e_ > r1:
                    new.append((r1, e_, l_, p_))
            out = new
    # tidy: merge identical neighbours, fold slivers (<0.8 s) into the previous shot
    tidy = []
    for s in out:
        if tidy and tidy[-1][2:] == s[2:]:
            tidy[-1] = (tidy[-1][0], s[1]) + s[2:]
        elif tidy and s[1] - s[0] < 0.8:
            tidy[-1] = (tidy[-1][0], s[1]) + tidy[-1][2:]
        else:
            tidy.append(s)
    out = tidy
    # hand-placed shots from edl.json win over the automatic choice (and may be short)
    for fs in EDL.get("force_shots", []):
        fa, fb, fl, fp = fs[:4]
        if len(fs) > 4 and fs[4] != section_id:
            continue
        if fb <= a or fa >= b:
            continue
        fa, fb = max(fa, a), min(fb, b)
        new = []
        for s, e, l, p in out:
            if e <= fa or s >= fb:
                new.append((s, e, l, p))
                continue
            if s < fa:
                new.append((s, fa, l, p))
            if e > fb:
                new.append((fb, e, l, p))
        new.append((fa, fb, fl, fp))
        out = sorted(new)
        # drop automatic slivers the override left behind
        cleaned = []
        for s in out:
            if cleaned and s[1] - s[0] < 0.6 and not (s[0] == fa and s[1] == fb):
                cleaned[-1] = (cleaned[-1][0], s[1]) + cleaned[-1][2:]
            else:
                cleaned.append(s)
        out = cleaned
    return out


# ---- overlay graphics -------------------------------------------------------------------------
def font(size, weight="Bold"):
    path = "/System/Library/Fonts/Avenir Next.ttc"
    for idx in range(12):
        try:
            f = ImageFont.truetype(path, size, index=idx)
        except Exception:
            break
        if f.getname()[1].replace(" ", "").lower() == weight.replace(" ", "").lower():
            return f
    return ImageFont.truetype(path, size, index=0)


def spaced(draw, xy, text, fnt, fill, spacing, stroke=0, stroke_fill=None):
    x, y = xy
    for ch in text:
        draw.text((x, y), ch, font=fnt, fill=fill, stroke_width=stroke, stroke_fill=stroke_fill)
        x += draw.textlength(ch, font=fnt) + spacing
    return x


def spaced_len(draw, text, fnt, spacing):
    return sum(draw.textlength(c, font=fnt) + spacing for c in text) - spacing


# ---- graphics style: "Game show" (chosen by Ahsan) -------------------------------------------------
YELLOW = (255, 214, 10)       # answer / name badges
RED = (232, 52, 52)           # imposter + wrong
GREEN = (48, 190, 92)         # correct
INK = (15, 15, 15)            # text on yellow
DARK = (15, 15, 18)           # banners / cards
PAPER = YELLOW                # kept for older callers
ROUNDED = "/Library/Fonts/SF-Compact-Rounded-Black.otf"


def gfont(size):
    """Chunky rounded display font for every on-screen graphic (falls back to Avenir Next Heavy)."""
    try:
        return ImageFont.truetype(ROUNDED, size)
    except Exception:
        return font(size, "Heavy")


def make_card(path, kicker, title, sub=None, lineup=None):
    im = Image.new("RGBA", (W, H), BG + (228,))
    d = ImageDraw.Draw(im)
    fk, ft, fs = gfont(44), gfont(170), gfont(52)
    top = 300 if lineup else 350
    kw = spaced_len(d, kicker, fk, 8)
    # kicker on a yellow pill
    d.rounded_rectangle([(W - kw) / 2 - 34, top - 12, (W + kw) / 2 + 34, top + 66], 39, fill=YELLOW + (255,))
    spaced(d, ((W - kw) / 2, top), kicker, fk, INK + (255,), 8)
    tw = d.textlength(title, font=ft)
    d.text(((W - tw) / 2, top + 90), title, font=ft, fill=(255, 255, 255, 255), stroke_width=6, stroke_fill=(0, 0, 0, 255))
    if sub:
        sw = d.textlength(sub, font=fs)
        d.text(((W - sw) / 2, top + 300), sub, font=fs, fill=YELLOW + (255,))
    if lineup:
        fg = gfont(52)
        txt = "   ".join(f"{i + 1}  {g}" for i, g in enumerate(lineup))
        tw = d.textlength(txt, font=fg)
        d.text(((W - tw) / 2, top + 400), txt, font=fg, fill=(255, 255, 255, 255))
    im.save(path)


def make_endcard(path, title):
    """~9 s end screen: title plus empty slots where YouTube's end-screen video and subscribe elements go."""
    im = Image.new("RGBA", (W, H), BG + (255,))
    d = ImageDraw.Draw(im)
    ft = font(64, "Demi Bold")
    tw = d.textlength(title, font=ft)
    d.text(((W - tw) / 2, 150), title, font=ft, fill=(255, 255, 255, 255))
    # YouTube end-screen safe slots: a 16:9 video box and a round subscribe button
    d.rounded_rectangle([300, 380, 300 + 800, 380 + 450], 28, outline=(70, 72, 78, 255), width=4)
    d.ellipse([1300, 455, 1300 + 300, 455 + 300], outline=(70, 72, 78, 255), width=4)
    im.save(path)


def make_scorecard(path, kicker, scores):
    """Full-screen standings card: yellow kicker pill, then one big pill per person - green = leading,
    red = last, yellow = in between."""
    im = Image.new("RGBA", (W, H), BG + (255,))
    d = ImageDraw.Draw(im)
    fk, fn, fp = gfont(44), gfont(64), gfont(120)
    kw = spaced_len(d, kicker, fk, 8)
    top = 250
    d.rounded_rectangle([(W - kw) / 2 - 34, top - 12, (W + kw) / 2 + 34, top + 66], 39, fill=YELLOW + (255,))
    spaced(d, ((W - kw) / 2, top), kicker, fk, INK + (255,), 8)
    pts = [v for _, v in scores]
    hi, lo = max(pts), min(pts)
    cw, ch, gap = 470, 380, 60
    x0 = (W - (len(scores) * cw + (len(scores) - 1) * gap)) / 2
    for i, (name, v) in enumerate(scores):
        col = GREEN if v == hi else (RED if v == lo else YELLOW)
        ink = (255, 255, 255) if col != YELLOW else INK
        x, y = x0 + i * (cw + gap), 420
        d.rounded_rectangle([x, y, x + cw, y + ch], 48, fill=col + (255,))
        num = f"{v:g}"
        tw = d.textlength(num, font=fp)
        d.text((x + (cw - tw) / 2, y + 60), num, font=fp, fill=ink + (255,))
        nw = d.textlength(name, font=fn)
        d.text((x + (cw - nw) / 2, y + 245), name, font=fn, fill=ink + (255,))
    im.save(path)


def make_board(path, g):
    """Fast Money answer board in the app's blue-table style, filled in as the game goes."""
    w, h = 1248, int(g.get("h", 1040))       # shorter board for fewer rows (e.g. a vertical Short)
    im, d = _card(w, h, 30, (20, 21, 26, 250))
    M = SHADOW_M
    # blue table
    px0, py0, px1, py1 = M + 28, M + 112, M + w - 28, M + h - 28
    grad = Image.new("RGBA", (px1 - px0, py1 - py0))
    gd = ImageDraw.Draw(grad)
    for yy in range(py1 - py0):
        f_ = yy / (py1 - py0)
        gd.line([(0, yy), (px1 - px0, yy)], fill=(int(38 - 16 * f_), int(84 - 32 * f_), int(205 - 60 * f_), 255))
    mask = Image.new("L", grad.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, grad.size[0] - 1, grad.size[1] - 1], 22, fill=255)
    im.paste(grad, (px0, py0), mask)
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([px0, py0, px1, py1], 22, outline=(14, 30, 86, 255), width=5)
    # header pill
    fk = gfont(40)
    kick = g.get("title", "FAST MONEY · NO SOUND")
    kw = spaced_len(d, kick, fk, 6)
    if g.get("title_style") == "outline":     # white letters, black outline (no pill)
        spaced(d, (M + (w - kw) / 2, M + 34), kick, fk, (255, 255, 255, 255), 6, stroke=5, stroke_fill=(0, 0, 0, 255))
    elif g.get("title_style") == "outline_dark":   # black letters, white outline (no pill)
        spaced(d, (M + (w - kw) / 2, M + 34), kick, fk, (0, 0, 0, 255), 6, stroke=5, stroke_fill=(255, 255, 255, 255))
    else:
        d.rounded_rectangle([M + (w - kw) / 2 - 30, M + 26, M + (w + kw) / 2 + 30, M + 92], 33, fill=YELLOW + (255,))
        spaced(d, (M + (w - kw) / 2, M + 34), kick, fk, INK + (255,), 6)
    fh, fl, fa = gfont(40), gfont(30), gfont(54)
    cols = [px0 + 34, (px0 + px1) / 2 + 14]
    cw = (px1 - px0) / 2 - 48
    for c, name in zip(cols, g.get("players", ["AHSAN", "AHMAD"])):
        spaced(d, (c, py0 + 22), name, fh, (255, 255, 255, 255), 4)
    rows = g["rows"]
    top = py0 + 86
    rh = (py1 - 26 - top) / len(rows)
    for i, (label, a1, a2) in enumerate(rows):
        y = top + i * rh
        cur = g.get("current") == i
        if label:
            d.text((cols[0], y), f"{i + 1}. {label}", font=fl, fill=(YELLOW if cur else (225, 232, 255)) + (255,))
        else:
            d.text((cols[0], y), f"{i + 1}.", font=fl, fill=(150, 170, 225, 255))
        by0, by1 = y + 44, y + rh - 18
        for c, ans in zip(cols, (a1, a2)):
            d.rounded_rectangle([c, by0, c + cw, by1], 10, fill=(6, 6, 8, 255) if label else (10, 18, 50, 200),
                                outline=YELLOW + (255,) if cur else None, width=5 if cur else 0)
            if ans:
                tw, th, l, t = _text_box(d, fa, ans)
                d.text((c + 26 - l, by0 + (by1 - by0 - th) / 2 - t), ans, font=fa, fill=(255, 255, 255, 255))
    im.save(path)
    return im.size


def make_hand_item(path, g):
    """A picture (e.g. the merch) that appears on someone's hand, with a soft shadow."""
    from PIL import ImageFilter
    src = Image.open(os.path.join(PROJ, g.get("image", "edit/assets/merch.png"))).convert("RGBA")
    tw = int(g.get("size", 300))
    src = src.resize((tw, int(src.size[1] * tw / src.size[0])), Image.LANCZOS)
    M = SHADOW_M
    im = Image.new("RGBA", (src.size[0] + 2 * M, src.size[1] + 2 * M), (0, 0, 0, 0))
    sh = Image.new("RGBA", im.size, (0, 0, 0, 0))
    a = src.split()[3].point(lambda v: int(v * 0.45))
    sh.paste((0, 0, 0, 255), (M, M + 8), a)
    im.alpha_composite(sh.filter(ImageFilter.GaussianBlur(10)))
    im.alpha_composite(src, (M, M))
    im.save(path)
    return im.size


def make_verdict(path, text, ok):
    """Dark pill with a green check / red cross disc in front of the text."""
    f = gfont(48)
    tmp = ImageDraw.Draw(Image.new("RGBA", (10, 10)))
    tw, th, l, t = _text_box(tmp, f, text)
    h, disc = 84, 56
    w = 22 + disc + 20 + tw + 36
    im, d = _card(w, h, h // 2, DARK + (240,))
    M = SHADOW_M
    cx, cy = M + 22 + disc / 2, M + h / 2
    d.ellipse([cx - disc / 2, cy - disc / 2, cx + disc / 2, cy + disc / 2], fill=(GREEN if ok else RED) + (255,))
    if ok:
        d.line([(cx - 13, cy + 1), (cx - 3, cy + 11), (cx + 14, cy - 10)], fill=(255, 255, 255, 255), width=8, joint="curve")
    else:
        d.line([(cx - 11, cy - 11), (cx + 11, cy + 11)], fill=(255, 255, 255, 255), width=8)
        d.line([(cx - 11, cy + 11), (cx + 11, cy - 11)], fill=(255, 255, 255, 255), width=8)
    d.text((M + 22 + disc + 20 - l, M + (h - th) / 2 - t), text, font=f, fill=(255, 255, 255, 255))
    im.save(path)
    return im.size


SHADOW_M = 28               # transparent margin around every graphic (room for the soft shadow)


def _card(w, h, radius, fill):
    """Rounded card with a soft drop shadow, on a transparent canvas with SHADOW_M margin."""
    from PIL import ImageFilter
    M = SHADOW_M
    im = Image.new("RGBA", (w + 2 * M, h + 2 * M), (0, 0, 0, 0))
    sh = Image.new("RGBA", im.size, (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle([M, M + 6, M + w - 1, M + h + 5], radius, fill=(0, 0, 0, 110))
    im.alpha_composite(sh.filter(ImageFilter.GaussianBlur(12)))
    ImageDraw.Draw(im).rounded_rectangle([M, M, M + w - 1, M + h - 1], radius, fill=fill)
    return im, ImageDraw.Draw(im)


def _text_box(d, fnt, text):
    l, t, r, b_ = d.textbbox((0, 0), text, font=fnt)
    return r - l, b_ - t, l, t


def make_pill(path, text, size=50, fill=YELLOW, ink=INK, alpha=255):
    """Game-show pill: fully rounded, chunky rounded type, optically centred."""
    f = gfont(size)
    tmp = ImageDraw.Draw(Image.new("RGBA", (10, 10)))
    tw, th, l, t = _text_box(tmp, f, text)
    h = int(size * 1.6)
    w = tw + int(size * 1.1)
    im, d = _card(w, h, h // 2, fill + (alpha,))
    d.text((SHADOW_M + (w - tw) / 2 - l, SHADOW_M + (h - th) / 2 - t), text, font=f, fill=ink + (255,))
    im.save(path)
    return im.size


def make_tag(path, name):
    return make_pill(path, name, 42)


def make_banner(path, text, sub=None, big=False):
    """The line that was said: white text on a dark pill (answers stay the yellow accent).
    Too wide for the frame -> two balanced lines in a taller rounded card."""
    size = 66 if big else 50
    f = gfont(size)
    tmp = ImageDraw.Draw(Image.new("RGBA", (10, 10)))
    maxw = W - 240
    if _text_box(tmp, f, text)[0] + int(size * 1.1) <= maxw:
        return make_pill(path, text, size, DARK, (255, 255, 255), 238)
    # a list joined by " · " breaks between items (never inside "$3 Crossbow"); plain text breaks between words
    items = text.split(" · ")
    pieces_, sep = (items, " · ") if len(items) > 1 else (text.split(), " ")
    best = None
    for k in range(1, len(pieces_)):
        a, b = sep.join(pieces_[:k]), sep.join(pieces_[k:])
        wmax = max(_text_box(tmp, f, a)[0], _text_box(tmp, f, b)[0])
        if best is None or wmax < best[0]:
            best = (wmax, a, b)
    _, l1, l2 = best
    lh = int(size * 1.25)
    w = best[0] + int(size * 1.4)
    h = 2 * lh + int(size * 0.9)
    im, d = _card(w, h, min(h // 2, 56), DARK + (238,))
    for n, line in enumerate((l1, l2)):
        tw, th, l, t = _text_box(d, f, line)
        y0 = SHADOW_M + int(size * 0.45) + n * lh
        d.text((SHADOW_M + (w - tw) / 2 - l, y0 + (lh - th) / 2 - t), line, font=f, fill=(255, 255, 255, 255))
    im.save(path)
    return im.size


def make_stack(path, rows):
    """Sticky answers-so-far card: dark card, yellow labels, white answers."""
    fl, fa = gfont(30), gfont(50)
    tmp = ImageDraw.Draw(Image.new("RGBA", (10, 10)))
    w = max(max(_text_box(tmp, fl, l.upper())[0] + 3 * len(l), _text_box(tmp, fa, a)[0]) for l, a in rows) + 92
    rh = 112
    h = 22 + rh * len(rows) + 8
    im, d = _card(w, h, 32, DARK + (238,))
    M = SHADOW_M
    for n, (l, a) in enumerate(rows):
        y = M + 22 + n * rh
        x = M + 46
        for ch in l.upper():
            d.text((x, y), ch, font=fl, fill=YELLOW + (255,))
            x += d.textlength(ch, font=fl) + 3
        d.text((M + 46, y + 36), a, font=fa, fill=(255, 255, 255, 255))
        if n < len(rows) - 1:
            d.line([M + 46, y + rh - 10, M + w - 46, y + rh - 10], fill=(60, 62, 68, 255), width=2)
    im.save(path)
    return im.size


def make_chip(path, text, style="answer"):
    """Answer badge on a person's picture (yellow); the imposter reveal is red."""
    if style == "imposter":
        return make_pill(path, text.upper() + "!", 42, RED, (255, 255, 255))
    return make_pill(path, text, 50)


def make_question(path, asker, text):
    fk, fq = font(30, "Demi Bold"), font(56, "Demi Bold")
    tmp = ImageDraw.Draw(Image.new("RGBA", (10, 10)))
    kicker = f"{asker.upper()} IS ASKING  ·  THEY CAN'T HEAR"
    tw = int(max(tmp.textlength(f"“{text}”", font=fq), spaced_len(tmp, kicker, fk, 4)))
    bw, bh = tw + 96, 170
    im = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([0, 0, bw - 1, bh - 1], 22, fill=BG + (235,))
    spaced(d, (48, 24), kicker, fk, ORANGE + (255,), 4)
    d.text((48, 68), f"“{text}”", font=fq, fill=(255, 255, 255, 255))
    im.save(path)
    return im.size


# ---- rendering --------------------------------------------------------------------------------
GRID_TILES = [(16, 16, 618, 1048), (651, 16, 618, 1048), (1286, 16, 618, 1048)]
TWO_TILES = [(16, 16, 936, 1048), (968, 16, 936, 1048)]
BOARD_TILES = [(1296, 24, 600, 338), (1296, 375, 600, 338), (1296, 726, 600, 338)]   # faces column next to the Fast Money board


_DIMS = {}


def src_dims(path):
    """(w, h) of a video file's first stream (cached). Cameras aren't always 16:9 (Ep 4: Ahsan's was 640x480)."""
    if path not in _DIMS:
        r = subprocess.run([FF, "-hide_banner", "-i", path], capture_output=True, text=True).stderr
        m = re.search(r"Video:.*?(\d{3,5})x(\d{3,5})", r)
        _DIMS[path] = (int(m.group(1)), int(m.group(2))) if m else (1920, 1080)
    return _DIMS[path]


def src_ar(path):
    w, h = src_dims(path)
    return w / h


def cover(tw, th, ar, cx=0.5, cy=None):
    """Scale a source of aspect ar to cover tw x th; return (sw, sh, x0, y0) of the crop, centred on the face."""
    sw, sh = int(round(th * ar / 2)) * 2, th
    if sw < tw:
        sw, sh = tw, int(round(tw / ar / 2)) * 2
    x0 = int(min(max(cx * sw - tw / 2, 0), sw - tw))
    yc = (sh - th) * 0.4 if cy is None else cy * sh - th * 0.45
    y0 = int(min(max(yc, 0), sh - th))
    return sw, sh, x0, y0


_VTRACK, _TWO_Z, _TWO_CACHE = {}, {}, {}


def vision_track(f):
    """Apple Vision face boxes of a camera file (edit/facetrack.py -> edit/work/facetrack_<cam>.json), or None."""
    k = os.path.basename(f)[:-4]
    if k not in _VTRACK:
        p = os.path.join(PROJ, "edit", "work", f"facetrack_{k}.json")
        _VTRACK[k] = json.load(open(p)) if os.path.exists(p) else None
    return _VTRACK[k]


def eye_y(f, t0=None, t1=None):
    """Median eye height (0..1 from the top) in a camera file over [t0, t1] on its own clock (whole file if None):
    the Vision face-box centre minus 15% of the box height."""
    tr = vision_track(f)
    if not tr:
        return None
    fps, n = tr["fps"], len(tr["cy"])
    i0 = 0 if t0 is None else max(int(t0 * fps), 0)
    i1 = n if t1 is None else min(int(t1 * fps) + 1, n)
    v = [c - 0.15 * h for c, h in zip(tr["cy"][i0:i1], tr["fh"][i0:i1]) if c is not None and h]
    return float(np.median(v)) if len(v) >= 3 else None


def two_frames(p):
    """Side-by-side shots ("two") with both people's eyes on the same line (Ep 4: "make the heads level").
    Each camera covers its tile at one shared zoom for the whole episode (the smallest that lets both typical eye
    heights meet, so face sizes never jump between two-shots); each tile's vertical crop then puts that person's
    median eye height over this piece on a common line. Returns {person: (sw, sh, x0, y0)} or None."""
    if p.get("layout") != "two" or not EDL.get("two_eye_level") or len(p["people"]) != 2:
        return None
    key = (round(p["ep"], 3), p["frames"], tuple(p["people"]), json.dumps(p.get("cx", {}), sort_keys=True))
    if key in _TWO_CACHE:
        return _TWO_CACHE[key]
    src = []
    for n, who in enumerate(p["people"]):
        f, t, kind = source_for(who, p["ep"], p["offs"])
        if kind not in ("cam", "cam_flip"):
            return None
        tw, th = TWO_TILES[n][2], TWO_TILES[n][3]
        sw0, sh0, _, _ = cover(tw, th, src_ar(f))
        ea = eye_y(f)
        if ea is None:
            return None
        e = eye_y(f, t, t + p["frames"] / FPS)
        src.append((who, tw, th, sw0, sh0, ea if e is None else e, ea))
    zk = tuple(p["people"])
    if zk not in _TWO_Z:
        z, zmax = 1.0, EDL.get("two_zoom_max", 1.5)
        while z < zmax:
            lo = max(th - (1 - ea) * sh0 * z for _, _, th, _, sh0, _, ea in src)
            hi = min(ea * sh0 * z for _, _, th, _, sh0, _, ea in src)
            if lo <= hi - 0.04 * src[0][2]:          # slack, so most pieces' posture changes still line up
                break
            z += 0.01
        _TWO_Z[zk] = round(min(z, zmax), 2)
        print(f"  two-shot eye level: zoom {_TWO_Z[zk]:.2f} (median eye heights "
              + ", ".join(f"{w} {ea:.2f}" for w, *_, ea in src) + ")", flush=True)
    z = _TWO_Z[zk]
    lo = max(th - (1 - e) * sh0 * z for _, _, th, _, sh0, e, _ in src)
    hi = min(e * sh0 * z for _, _, th, _, sh0, e, _ in src)
    tgt = 0.42 * src[0][2]
    E = min(max(tgt, lo), hi) if lo <= hi else (lo + hi) / 2
    out = {}
    for who, tw, th, sw0, sh0, e, _ in src:
        sw, sh = int(round(sw0 * z / 2)) * 2, int(round(sh0 * z / 2)) * 2
        cx = p.get("cx", {}).get(who, 0.5)
        out[who] = (sw, sh, int(min(max(cx * sw - tw / 2, 0), sw - tw)), int(min(max(e * sh - E, 0), sh - th)))
    _TWO_CACHE[key] = out
    return out


def source_for(person, ep, offs):
    """(file, start_time, kind) of a person's camera at ep time."""
    if person == "ahsan":
        # Ahsan's camera file is the mirror image of how the app showed him; flip so every view matches
        return os.path.join(SRC, "cam_ahsan.mp4"), ep - AHSAN_MIC_OFF - cam_ahsan_off(ep), "cam_flip" if AHSAN_FLIP else "cam"
    if person != "omar" or not OMAR_LEGACY:
        return os.path.join(SRC, f"cam_{person}.mp4"), max(ep - offs[person] - CAM_OFF[person], 0), "cam"
    if ep >= OMAR_MIC_START:
        return os.path.join(SRC, "cam_omar2.mp4"), max(ep - offs["omar"] - CAM_OMAR_OFF, 0), "cam"
    if GAME_LAYOUT[0] <= ep < GAME_LAYOUT[1]:
        return os.path.join(SRC, "episode.mp4"), ep, "omar_strip"
    return os.path.join(SRC, "episode.mp4"), ep, "omar_tile"


def tile_chain(label_in, kind, tw, th, label_out, cx=0.5, ar=16 / 9, cy=None, frame=None):
    if kind in ("omar_tile", "omar_strip"):
        x, y, w, h = OMAR_TILE if kind == "omar_tile" else OMAR_STRIP
        return (f"[{label_in}]setpts=PTS-STARTPTS,crop={w}:{h}:{x}:{y},scale={tw}:{th}:force_original_aspect_ratio=increase,"
                f"crop={tw}:{th},setsar=1[{label_out}]")
    # camera -> tile: scale to cover the tile, then crop around the detected face (any aspect: 16:9 or 4:3)
    sw, sh, x, y = frame or cover(tw, th, ar, cx, cy)
    pre = "hflip," if kind == "cam_flip" else ""
    return f"[{label_in}]setpts=PTS-STARTPTS,{pre}scale={sw}:{sh},crop={tw}:{th}:{x}:{y},setsar=1[{label_out}]"


_face_cache = {}


def face_box(person, ep, offs):
    """(cx, cy, h) of the largest face, normalised 0..1, in a person's camera at ep (OpenCV Haar cascade)."""
    import cv2
    f, t, kind = source_for(person, ep, offs)
    if kind.startswith("omar_"):
        return None
    key = (person, round(t, 1))
    if key in _face_cache:
        return _face_cache[key]
    r = subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-ss", f"{max(t, 0):.2f}", "-i", f, "-frames:v", "1",
                        "-vf", "scale=640:-2", "-f", "rawvideo", "-pix_fmt", "gray", "-"], capture_output=True)
    box = None
    rows = len(r.stdout) // 640
    if rows >= 300 and len(r.stdout) == 640 * rows:
        img = np.frombuffer(r.stdout, np.uint8).reshape(rows, 640)
        if kind == "cam_flip":
            img = np.ascontiguousarray(img[:, ::-1])
        casc = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
        faces = casc.detectMultiScale(img, 1.1, 5, minSize=(50, 50))
        if len(faces):
            x, y, w, h = max(faces, key=lambda b: b[2] * b[3])
            box = ((x + w / 2) / 640, (y + h / 2) / rows, h / rows)
    _face_cache[key] = box
    return box


def face_cx(person, ep, offs):
    b = face_box(person, ep, offs)
    return b[0] if b else (0.5 if source_for(person, ep, offs)[2].startswith("omar_") else None)



def _hex(c):
    c = c.lstrip("#")
    return tuple(int(c[i:i + 2], 16) for i in (0, 2, 4))


PERSON_COLORS = {"ahsan": "#FFD60A", "ahmad": "#35C2F2", "omar": "#FF5D8F"}
FACE_D = 470                 # face circle diameter on the score card


def make_score_panels(prefix, kicker, scores):
    """Animated score card assets: one full-height panel per person in their own colour (name, score,
    a white ring where their face goes, 'IN THE LEAD' tag on the leader), a circle mask and a kicker pill."""
    cols = {**PERSON_COLORS, **EDL.get("person_colors", {})}
    n = len(scores)
    pw = W // n
    pts = [v for _, v in scores]
    hi = max(pts)
    lead = [v == hi for v in pts] if len(set(pts)) > 1 else [False] * n
    fn, fp, ft = gfont(80), gfont(200), gfont(36)
    out = []
    cy = 480
    for i, (name, v) in enumerate(scores):
        key = name.lower()
        im = Image.new("RGBA", (pw if i < n - 1 else W - pw * (n - 1), H), _hex(cols.get(key, "#FFD60A")) + (255,))
        d = ImageDraw.Draw(im)
        w_ = im.size[0]
        # subtle diagonal stripes for a game-show feel
        st = Image.new("RGBA", im.size, (0, 0, 0, 0))
        ds = ImageDraw.Draw(st)
        for k in range(-H, w_ + H, 110):
            ds.line([(k, H), (k + H, 0)], fill=(255, 255, 255, 38), width=34)
        im.alpha_composite(st)
        r = FACE_D // 2
        d.ellipse([w_ / 2 - r - 14, cy - r - 14, w_ / 2 + r + 14, cy + r + 14], fill=(255, 255, 255, 255))
        d.ellipse([w_ / 2 - r, cy - r, w_ / 2 + r, cy + r], fill=(15, 15, 18, 255))
        nm = name.upper()
        tw = spaced_len(d, nm, fn, 6)
        spaced(d, ((w_ - tw) / 2, 748), nm, fn, INK + (255,), 6)
        if lead[i]:
            tag = "IN THE LEAD"
            tl = spaced_len(d, tag, ft, 5)
            d.rounded_rectangle([(w_ - tl) / 2 - 28, 176, (w_ + tl) / 2 + 28, 236], 30, fill=(15, 15, 18, 255))
            spaced(d, ((w_ - tl) / 2, 184), tag, ft, (255, 255, 255, 255), 5)
        pth = f"{prefix}_panel{i}.png"
        im.save(pth)
        num = Image.new("RGBA", (w_, 260), (0, 0, 0, 0))
        dn = ImageDraw.Draw(num)
        txt = f"{v:g}"
        nw = dn.textlength(txt, font=fp)
        dn.text(((w_ - nw) / 2 + 6, 6), txt, font=fp, fill=(0, 0, 0, 70))
        dn.text(((w_ - nw) / 2, 0), txt, font=fp, fill=INK + (255,))
        npth = f"{prefix}_num{i}.png"
        num.save(npth)
        out.append((pth, npth, key))
    m = Image.new("L", (FACE_D, FACE_D), 0)
    ImageDraw.Draw(m).ellipse([0, 0, FACE_D - 1, FACE_D - 1], fill=255)
    m.save(f"{prefix}_mask.png")
    kim = Image.new("RGBA", (W, 120), (0, 0, 0, 0))
    dk = ImageDraw.Draw(kim)
    fk = gfont(44)
    kw = spaced_len(dk, kicker, fk, 8)
    dk.rounded_rectangle([(W - kw) / 2 - 34, 22, (W + kw) / 2 + 34, 100], 39, fill=(15, 15, 18, 245))
    spaced(dk, ((W - kw) / 2, 34), kicker, fk, (255, 255, 255, 255), 8)
    kim.save(f"{prefix}_kicker.png")
    return out, f"{prefix}_mask.png", f"{prefix}_kicker.png", cy


def pick_face_moment(person, ranges, offs):
    """A good few seconds of someone's face for the score card: their longest laugh in the game
    (falls back to a stretch where they talk); must have a detectable face."""
    cands = []
    r = REACT.get(person)
    for a, b in ranges:
        i0, i1 = int(a / STEP), int(b / STEP)
        if r is not None:
            seg = r[i0:i1].astype(int)
            idx = np.flatnonzero(np.diff(np.concatenate([[0], seg, [0]])))
            for s_, e_ in zip(idx[::2], idx[1::2]):
                cands.append(((e_ - s_) * STEP, a + s_ * STEP))
    cands.sort(reverse=True)
    for _, t in cands[:8]:
        t0 = max(t - 0.6, 0)
        b = face_box(person, t0 + 1.0, offs)
        if b:
            return t0, b
    for a, b in ranges:
        if b - a > 6:
            bx = face_box(person, a + 2, offs)
            if bx:
                return a + 1, bx
    return None


def render_scorecard_anim(job):
    """Full-screen animated standings: coloured panels slide up one after another, each person's live face
    plays in a circle, then the scores pop in."""
    path = job["path"]
    if os.path.exists(path) and os.path.getsize(path) > 1000:
        return path
    dur = job["frames"] / FPS
    panels, mask, kicker, cy = job["sc_assets"]
    n = len(panels)
    pw = W // n
    inputs, ch = [], []
    ch.append(f"color=c=0x{BG[0]:02x}{BG[1]:02x}{BG[2]:02x}:s={W}x{H}:r={FPS}:d={dur:.3f}[bg]")
    cur = "bg"
    def inp(*a):
        inputs.extend(a)
        return sum(1 for x in inputs if x == "-i") - 1
    km = inp("-loop", "1", "-t", f"{dur:.3f}", "-i", mask)
    ch.append(f"[{km}:v]format=gray,split={n}" + "".join(f"[m{i}]" for i in range(n)))
    for i, (pth, npth, key) in enumerate(panels):
        d0 = 0.10 * i
        ease = f"{H}*pow(max(0\\,1-(t-{d0:.2f})/0.45)\\,3)"
        yexp = f"if(lt(t\\,{d0:.2f})\\,{H}\\,{ease})"
        kp = inp("-loop", "1", "-t", f"{dur:.3f}", "-i", pth)
        ch.append(f"[{cur}][{kp}:v]overlay=x={i * pw}:y='{yexp}':eval=frame[p{i}]")
        cur = f"p{i}"
        fc = job["faces"].get(key)
        if fc:
            f, t, kind, (fx, fy, fh) = fc
            kf = inp("-ss", f"{max(t, 0):.3f}", "-t", f"{dur + 0.3:.3f}", "-i", f)
            side = min(max(fh * 2.3, 0.45), 1.0)
            flip = "hflip," if kind == "cam_flip" else ""
            ch.append(f"[{kf}:v]setpts=PTS-STARTPTS,{flip}crop=w='ih*{side:.4f}':h='ih*{side:.4f}':"
                      f"x='min(max(iw*{fx:.4f}-ow/2\\,0)\\,iw-ow)':y='min(max(ih*{fy:.4f}-oh*0.45\\,0)\\,ih-oh)',"
                      f"scale={FACE_D}:{FACE_D},fps={FPS},format=rgba[fr{i}]")
            ch.append(f"[fr{i}][m{i}]alphamerge[fc{i}]")
            fyexp = f"if(lt(t\\,{d0:.2f})\\,{H}\\,{ease})+{cy - FACE_D // 2}"
            ch.append(f"[{cur}][fc{i}]overlay=x={i * pw + (pw - FACE_D) // 2}:y='{fyexp}':eval=frame:shortest=0[f{i}]")
            cur = f"f{i}"
    for i, (pth, npth, key) in enumerate(panels):
        t1 = 0.75 + 0.18 * i
        kn = inp("-loop", "1", "-t", f"{dur:.3f}", "-i", npth)
        # pop: drops in from slightly above with a fade
        ch.append(f"[{kn}:v]format=rgba,fade=in:st={t1:.2f}:d=0.18:alpha=1[n{i}]")
        ny = f"832+if(lt(t\\,{t1 + 0.25:.2f})\\,-40*max(0\\,1-(t-{t1:.2f})/0.25)\\,0)"
        ch.append(f"[{cur}][n{i}]overlay=x={i * pw}:y='{ny}':eval=frame[q{i}]")
        cur = f"q{i}"
    kk = inp("-loop", "1", "-t", f"{dur:.3f}", "-i", kicker)
    ch.append(f"[{kk}:v]format=rgba,fade=in:st=0.35:d=0.3:alpha=1[kk]")
    ch.append(f"[{cur}][kk]overlay=0:30,format=yuv420p,setsar=1[out]")
    cmd = [FF, "-hide_banner", "-loglevel", "error", "-y", *inputs, "-filter_complex", ";".join(ch), "-map", "[out]",
           "-frames:v", str(job["frames"]), "-r", str(FPS),
           "-c:v", "h264_videotoolbox", "-b:v", "11M", "-maxrate", "16M", "-g", "60", "-an", path]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError("scorecard: " + r.stderr[-1500:])
    return path


def render_piece(job):
    if job.get("layout") == "scorecard" and job.get("faces") is not None:
        return render_scorecard_anim(job)
    path = job["path"]
    if os.path.exists(path) and os.path.getsize(path) > 1000:
        return path
    nfr, dur = job["frames"], job["frames"] / FPS
    inputs, chains = [], []
    lay = job["layout"]

    def add_input(f, t):
        inputs.extend(["-ss", f"{max(t, 0):.3f}", "-t", f"{dur + 0.5:.3f}", "-i", f])
        return len(inputs) // 6 - 1

    if lay == "clip":
        inputs.extend(["-i", job["file"]])
        chains.append(f"[0:v]scale={W}:{H}:force_original_aspect_ratio=decrease,pad={W}:{H}:(ow-iw)/2:(oh-ih)/2,"
                      f"fps={FPS},setsar=1[base]")
    elif lay in ("endcard", "scorecard"):
        inputs.extend(["-loop", "1", "-t", f"{dur + 0.5:.3f}", "-i", job["png"]])
        fin = ",fade=in:st=0:d=0.4" if lay == "endcard" else ""     # score cards cut in clean (no black frame)
        chains.append(f"[0:v]format=rgba,scale={W}:{H}{fin},setsar=1[base]")
    elif lay == "game":
        k = add_input(os.path.join(SRC, "episode.mp4"), job["ep"])
        chains.append(f"[{k}:v]scale={W}:{H},setsar=1[base]")
    elif lay == "lips":
        # tight 16:9 close-up centred on the mouth (for lip-reading in Fast Money)
        f, t, kind = source_for(job["people"][0], job["ep"], job["offs"])
        k = add_input(f, t)
        cx, my, z = job["cx"].get("_lips", [0.5, 0.6, 0.5])
        x0, y0 = min(max(cx - z / 2, 0), 1 - z), min(max(my - z / 2, 0), 1 - z)
        flip = "hflip," if kind == "cam_flip" else ""
        chains.append(f"[{k}:v]{flip}crop=iw*{z:.4f}:ih*{z:.4f}:iw*{x0:.4f}:ih*{y0:.4f},"
                      f"scale={W}:{H}:flags=lanczos,setsar=1[base]")
    elif lay == "solo":
        f, t, kind = source_for(job["people"][0], job["ep"], job["offs"])
        k = add_input(f, t)
        if kind in ("omar_tile", "omar_strip"):
            x, y, w, h = OMAR_TILE if kind == "omar_tile" else OMAR_STRIP
            chains.append(f"[{k}:v]crop={w}:{h}:{x}:{y},split[o1][o2]")
            chains.append(f"[o1]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},boxblur=40:4,eq=brightness=-0.18[bgb]")
            chains.append(f"[o2]scale=-2:1040[fg]")
            chains.append("[bgb][fg]overlay=(W-w)/2:20,setsar=1[base]")
        else:
            z0, z1 = job["zoom"]
            zexpr = f"({z0:.5f}+({z1 - z0:.5f})*t/{dur:.3f})"
            flip = "hflip," if kind == "cam_flip" else ""
            ar = src_ar(f)
            if ar >= 1.6:
                chains.append(f"[{k}:v]{flip}scale=w='2*trunc({W}*{zexpr}/2)':h='2*trunc({H}*{zexpr}/2)':eval=frame,"
                              f"crop={W}:{H}:(iw-{W})/2:(ih-{H})*0.4,setsar=1[base]")
            else:   # narrower than 16:9 (4:3): fill the width, crop top/bottom around the face
                cy = FACE_CY.get(job["people"][0], 0.42)
                chains.append(f"[{k}:v]{flip}scale=w='2*trunc({W}*{zexpr}/2)':h='2*trunc({W}*{zexpr}/{ar:.5f}/2)':eval=frame,"
                              f"crop={W}:{H}:(iw-{W})/2:'min(max(ih*{cy:.4f}-{H}*0.45\\,0)\\,ih-{H})',setsar=1[base]")
    else:
        tiles = {"grid": GRID_TILES, "board": BOARD_TILES}.get(lay, TWO_TILES)
        chains.append(f"color=c=0x{BG[0]:02x}{BG[1]:02x}{BG[2]:02x}:s={W}x{H}:r={FPS}:d={dur + 0.5:.3f}[bg0]")
        cur = "bg0"
        scr = job.get("screen")
        if scr:
            k = add_input(os.path.join(PROJ, scr["file"]), job["ep"] - scr["ep_offset"])
            cw, ch_, cx_, cy_ = scr.get("crop", [0, 0, 0, 0])
            crop = f"crop={cw}:{ch_}:{cx_}:{cy_}," if cw else ""
            bx, by, bw, bh = scr["box"]
            chains.append(f"[{k}:v]setpts=PTS-STARTPTS,fps={FPS},{crop}scale={bw}:{bh}:flags=lanczos,setsar=1[scr]")
            chains.append(f"[bg0][scr]overlay={bx}:{by}:shortest=0[bgs]")
            cur = "bgs"
        fr = two_frames(job) or {}
        for n, p in enumerate(job["people"]):
            f, t, kind = source_for(p, job["ep"], job["offs"])
            k = add_input(f, t)
            x, y, tw, th = tiles[n]
            chains.append(tile_chain(f"{k}:v", kind, tw, th, f"t{n}", job.get("cx", {}).get(p, 0.5), src_ar(f),
                                     FACE_CY.get(p) if src_ar(f) < 1.6 else None, frame=fr.get(p)))
            chains.append(f"[{cur}][t{n}]overlay={x}:{y}[bg{n + 1}]")
            cur = f"bg{n + 1}"
        chains.append(f"[{cur}]null[base]")
    cur = "base"
    for n, ov in enumerate(job["overlays"]):
        k = len(inputs) // 6
        inputs.extend(["-loop", "1", "-t", f"{dur + 0.5:.3f}", "-i", ov["png"]])
        fl = ["format=rgba"]
        if ov["fade_in"] is not None:
            fl.append(f"fade=in:st={ov['fade_in']:.3f}:d={0.16 if ov.get('rise') else 0.25}:alpha=1")
        if ov["fade_out"] is not None:
            fl.append(f"fade=out:st={ov['fade_out']:.3f}:d=0.35:alpha=1")
        chains.append(f"[{k}:v]{','.join(fl)}[ov{n}]")
        ypos = str(ov["y"])
        if ov.get("rise"):   # ease-out rise of 14 px over 0.2 s
            ypos = f"{ov['y']}+14*pow(max(0\\,1-(t-{ov['a']:.3f})/0.2)\\,2)"
        chains.append(f"[{cur}][ov{n}]overlay=x={ov['x']}:y='{ypos}':eval=frame:"
                      f"enable='between(t,{ov['a']:.3f},{ov['b']:.3f})'[c{n}]")
        cur = f"c{n}"
    if job.get("fade_to_black"):
        fl_ = job.get("fade_len", 1.0)
        chains.append(f"[{cur}]fade=out:st={max(dur - fl_, 0):.3f}:d={fl_:.3f}[fb]")
        cur = "fb"
    chains.append(f"[{cur}]fps={FPS},format=yuv420p[vout]")
    cmd = [FF, "-hide_banner", "-loglevel", "error", "-y"] + inputs + [
        "-filter_complex", ";".join(chains), "-map", "[vout]", "-frames:v", str(nfr),
        "-c:v", "h264_videotoolbox", "-b:v", "11M", "-maxrate", "16M", "-g", "60", "-r", str(FPS), "-an", path + ".tmp.mp4"]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"piece {path} failed:\n{' '.join(cmd)}\n{r.stderr[-3000:]}")
    os.replace(path + ".tmp.mp4", path)
    return path


def render_swipe(p, prev_path, next_path):
    """0.6 s game-show swipe: last frame of the previous shot slides off left, a yellow panel sweeps across,
    and the first frame of the next section (its title card) slides in."""
    key = hashlib.md5(f"{prev_path}|{next_path}|{p['frames']}|swipe1".encode()).hexdigest()[:16]
    p["path"] = os.path.join(WORK, "pieces", f"swipe_{key}.mp4")
    if os.path.exists(p["path"]) and os.path.getsize(p["path"]) > 1000:
        return
    a_png, b_png = p["path"] + ".a.png", p["path"] + ".b.png"
    subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-y", "-sseof", "-0.1", "-i", prev_path, "-update", "1",
                    "-frames:v", "1", a_png], check=True)
    subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-y", "-i", next_path, "-frames:v", "1", b_png], check=True)
    d = p["frames"] / FPS / 2
    yl = f"0x{YELLOW[0]:02X}{YELLOW[1]:02X}{YELLOW[2]:02X}"
    fc = (f"[0:v]fps={FPS},scale={W}:{H},format=yuv420p,setsar=1[a];"
          f"color=c={yl}:s={W}x{H}:r={FPS}:d={2 * d + 0.2:.3f},format=yuv420p,setsar=1[y];"
          f"[1:v]fps={FPS},scale={W}:{H},format=yuv420p,setsar=1[b];"
          f"[a][y]xfade=transition=slideleft:duration={d:.3f}:offset=0[ay];"
          f"[ay][b]xfade=transition=slideleft:duration={d:.3f}:offset={d:.3f},format=yuv420p[vout]")
    subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-y", "-loop", "1", "-t", f"{d:.3f}", "-i", a_png,
                    "-loop", "1", "-t", f"{d + 0.2:.3f}", "-i", b_png, "-filter_complex", fc, "-map", "[vout]",
                    "-frames:v", str(p["frames"]), "-c:v", "h264_videotoolbox", "-b:v", "11M", "-g", "60",
                    "-r", str(FPS), "-an", p["path"] + ".tmp.mp4"], check=True)
    os.replace(p["path"] + ".tmp.mp4", p["path"])
    for f in (a_png, b_png):
        os.remove(f)


# ---- audio ------------------------------------------------------------------------------------
def read_wav24(path):
    w = wave.open(path)
    sr, n, sw = w.getframerate(), w.getnframes(), w.getsampwidth()
    raw = w.readframes(n)
    if sw == 3:
        b = np.frombuffer(raw, np.uint8).reshape(-1, 3)
        x = (b[:, 0].astype(np.int32) | (b[:, 1].astype(np.int32) << 8) | (b[:, 2].astype(np.int32) << 16))
        x = np.where(x >= 1 << 23, x - (1 << 24), x).astype(np.float32) / (1 << 23)
    else:
        x = np.frombuffer(raw, np.int16).astype(np.float32) / 32768
    assert sr == 48000, (path, sr)
    return x


def speech_rms_db(x, mask=None):
    h = 4800
    n = len(x) // h
    r = 20 * np.log10(np.sqrt((x[: n * h].reshape(n, h) ** 2).mean(1)) + 1e-9)
    if mask is not None:
        r = r[mask[:n]]
    act = r[r > -45]
    return float(np.median(act)) if len(act) else -30.0


def build_audio(pieces, act, sfx, wavpath, events=()):
    SR = 48000
    print("  loading audio tracks…", flush=True)
    # the mix can play a different (cleaned) file than the one detection reads; same clock, sample-aligned
    VSRC = {k: EDL.get("voice_src", {}).get(k, MICS[k]) for k in PEOPLE}
    tr = {k: read_wav24(os.path.join(PROJ, VSRC[k])) for k in PEOPLE}
    for k, chain in EDL.get("voice_fx", {}).items():     # per-person clean-up (EQ / compression) before levelling
        st_ = os.stat(os.path.join(PROJ, VSRC[k]))
        key = hashlib.md5((VSRC[k] + chain + f"{st_.st_size}-{int(st_.st_mtime)}").encode()).hexdigest()[:10]
        fx = os.path.join(SRC, f"{k}_fx_{key}.wav")
        if not os.path.exists(fx):
            subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-y", "-i", os.path.join(PROJ, VSRC[k]), "-af", chain,
                            "-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le", fx], check=True)
        tr[k] = read_wav24(fx)
    ep_raw = read_wav24(os.path.join(SRC, "episode_audio.wav"))
    ep_dn = read_wav24(os.path.join(SRC, "episode_audio_dn.wav"))
    TARGET = -24.0
    gain = {k: 10 ** ((TARGET + EDL.get("voice_gain_db", {}).get(k, 0.0) - speech_rms_db(v)) / 20) for k, v in tr.items()}
    # early Omar = gated episode audio
    gate = np.zeros(int(OMAR_MIC_START * 10) + 1, bool)
    # Omar's pre-14:28 voice comes from the call audio; before he joined, "Omar*" words are just bleed
    early = sorted((w["start"], w["end"]) for w in WORDS if w["speaker"] == "Omar*" and w["start"] >= OMAR_JOINED)
    groups = []
    for s, e in early:
        if groups and s - groups[-1][1] < 0.6:
            groups[-1][1] = e
            groups[-1][2] += 1
        else:
            groups.append([s, e, 1])
    gw = [(s - 0.25, e + 0.35) for s, e, c in groups if c >= 2]
    for s, e in gw:
        gate[max(int(s * 10), 0): int(e * 10) + 1] = True
    g_ep = 10 ** ((TARGET - speech_rms_db(ep_dn[: int(OMAR_MIC_START * SR)], np.repeat(gate, 1)[: int(OMAR_MIC_START * 10)])) / 20)
    g_sfx = 10 ** ((TARGET - speech_rms_db(ep_raw)) / 20)
    print("  gains dB:", {k: round(20 * math.log10(v), 1) for k, v in gain.items()},
          "omar-early", round(20 * math.log10(g_ep), 1), "sfx", round(20 * math.log10(g_sfx), 1), flush=True)

    def ramp_mask(windows, t0, n, r=0.04):
        """0..1 mask for samples t0..t0+n/SR covering windows with r-second ramps."""
        m = np.zeros(n, np.float32)
        t = t0 + np.arange(n) / SR
        for a, b in windows:
            if b < t0 - r or a > t0 + n / SR + r:
                continue
            m = np.maximum(m, np.clip(np.minimum((t - a) / r + 0.5, (b - t) / r + 0.5), 0, 1))
        return m

    def mic_slice(k, st, n):
        i = int(round(st * SR))
        x = tr[k]
        out = np.zeros(n, np.float32)
        lo, hi = max(i, 0), min(i + n, len(x))
        if hi > lo:
            out[lo - i: hi - i] = x[lo:hi] * gain[k]
        return out

    def envelope_active(x, thresh_db=-40, win=0.02, smooth=0.12):
        """0..1 'someone is talking on this mic' curve, smoothed so ducking doesn't pump."""
        h = int(win * SR)
        nb = -(-len(x) // h)
        xp = np.pad(x, (0, nb * h - len(x)))
        r = 20 * np.log10(np.sqrt((xp.reshape(nb, h) ** 2).mean(1)) + 1e-9)
        k = max(int(smooth / win), 1)
        a = np.convolve((r > thresh_db).astype(np.float32), np.ones(2 * k + 1), "same") > 0   # hold open around speech
        a = np.convolve(a.astype(np.float32), np.ones(k) / k, "same")                         # soft edges
        return np.clip(np.repeat(a, h)[: len(x)], 0, 1).astype(np.float32)

    # ---- sound effects: one clean sample per effect, laid on top of the voices (no more swapping to call audio)
    markers = load_json(os.path.join(PROJ, MARKERS))
    snd = [(m["label"], m["t"] / 1000) for m in markers if m["type"] == "sound"]
    PRE = 0.6
    kept = [(p["ep"], p["ep"] + p["frames"] / FPS) for p in pieces if p["ep"] is not None]
    snd_play = [(l, t) for l, t in snd if any(a <= t < b for a, b in kept)]   # only effects whose trigger is in the cut
    samples = {}
    for label in sorted({l for l, _ in snd}):
        dur = EDL["sfx_seconds"].get(label, 1.5)
        best = None
        for l, t in snd:
            if l != label:
                continue
            a, b = t - PRE, t + dur
            v = -120.0
            for k, off in [(k, AHSAN_MIC_OFF if k == "ahsan" else (MIC_OFF[k] if MIC_OFF else {"ahmad": 0.42, "omar": OMAR_MIC_START}[k])) for k in PEOPLE]:
                s = mic_slice(k, a - off, int((b - a) * SR))
                v = max(v, 20 * np.log10(np.sqrt((s ** 2).mean()) + 1e-9))
            if t < OMAR_MIC_START and any(gs < b and ge > a for gs, ge in gw):
                v = max(v, -20.0)   # Omar was talking on the call audio
            if best is None or v < best[0]:
                best = (v, t)
        t = best[1]
        smp = ep_raw[int((t - PRE) * SR): int((t + dur) * SR)].copy() * g_sfx
        h = 2400
        cap = 10 ** ((TARGET + 6) / 20)
        for j in range(0, len(smp), h):
            r = np.sqrt((smp[j:j + h] ** 2).mean()) + 1e-9
            if r > cap:
                smp[j:j + h] *= cap / r
        f = int(0.03 * SR)
        smp[:f] *= np.linspace(0, 1, f)
        smp[-f:] *= np.linspace(1, 0, f)
        samples[label] = smp
        print(f"  sfx '{label}': sample from {t:.1f}s (voices there {best[0]:.0f} dB)", flush=True)

    # ---- talk-over ducking: when one person clearly has the floor, dip anyone *speaking* over them.
    # Laughs/reactions have no words, so they are never ducked; quick even back-and-forth isn't either.
    duck_gain = DUCK if DUCK else compute_duck(act)

    # hand-set boosts for a quiet line: {"who", "from", "to", "db"} (applied on top of ducking, 50 ms ramps)
    boost = {k: np.ones(NSTEP, np.float32) for k in PEOPLE}
    for gr in EDL.get("gain_ranges", []):
        boost[gr["who"]][int(gr["from"] / STEP): int(gr["to"] / STEP) + 1] = 10 ** (gr["db"] / 20)
    for k in PEOPLE:
        boost[k] = np.convolve(boost[k], np.ones(2) / 2, "same").astype(np.float32)

    def duck_curve(k, tt):
        return (np.interp(tt / STEP, np.arange(NSTEP), duck_gain[k]) *
                np.interp(tt / STEP, np.arange(NSTEP), boost[k])).astype(np.float32)

    mutes = EDL.get("mute", [])
    total = sum(p["frames"] for p in pieces) * (SR // FPS)
    mix = np.zeros(total, np.float32)
    pos = 0
    fade = int(0.008 * SR)
    prev_end = None
    content_end = None
    for p in pieces:
        n = p["frames"] * (SR // FPS)
        ep0 = p["ep"]
        if ep0 is None and p["layout"] == "clip":   # inserted clip keeps its own soundtrack
            r = subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-i", p["file"], "-vn", "-ac", "1", "-ar", str(SR),
                                "-f", "f32le", "-"], capture_output=True)
            x = np.frombuffer(r.stdout, np.float32)[:n]
            if len(x):
                rms = 20 * np.log10(np.sqrt((x ** 2).mean()) + 1e-9)
                g = 10 ** ((TARGET + 2 + p.get("gain_db", 0) - rms) / 20)   # sit just above speech level
                seg = np.zeros(n, np.float32)
                seg[:len(x)] = x * g
                f_ = int(0.01 * SR)
                seg[-f_:] *= np.linspace(1, 0, f_)
                if pos >= fade:
                    mix[pos - fade:pos] *= np.linspace(1, 0, fade)
                mix[pos:pos + n] = seg
            pos += n
            prev_end = None
            continue
        if p["layout"] == "scorecard":
            if p.get("music"):
                r = subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-i", os.path.join(PROJ, p["music"]), "-vn",
                                    "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True)
                x = np.frombuffer(r.stdout, np.float32)[:n].copy()
                if len(x):
                    x *= 10 ** ((TARGET - 3 - 20 * np.log10(np.sqrt((x ** 2).mean()) + 1e-9)) / 20)
                    f_ = int(0.05 * SR)
                    x[:f_] *= np.linspace(0, 1, f_)
                    fo2 = min(int(0.6 * SR), len(x))
                    x[-fo2:] *= np.linspace(1, 0, fo2)
                    if pos >= fade:
                        mix[pos - fade:pos] *= np.linspace(1, 0, fade)
                    mix[pos:pos + len(x)] += x
            pos += n
            prev_end = None
            continue
        if p["layout"] == "swipe":
            wf = os.path.join(PROJ, EDL.get("swipe", {}).get("sound", "edit/assets/whoosh.wav"))
            if os.path.exists(wf):
                wh = read_wav24(wf)
                wh = wh * 10 ** ((TARGET - 4 - 20 * np.log10(np.sqrt((wh ** 2).mean()) + 1e-9)) / 20)
                lead = int(0.12 * SR)                     # swell starts just before the picture moves
                a0 = max(pos - lead, 0)
                seg_len = min(len(wh), len(mix) - a0)
                if pos >= fade:
                    mix[pos - fade:pos] *= np.linspace(1, 0, fade)
                mix[a0:a0 + seg_len] += wh[:seg_len]
            pos += n
            prev_end = None
            continue
        if ep0 is None:            # end card: silence after the last line fades out
            if content_end is None:
                content_end = pos
            pos += n
            continue
        offs = {"ahsan": AHSAN_MIC_OFF, **{k: p["offs"][k] for k in PEOPLE if k != "ahsan"}}
        tt = ep0 + np.arange(n) / SR
        seg = np.zeros(n, np.float32)
        voices = {}
        for k in PEOPLE:
            v = mic_slice(k, ep0 - offs[k], n) * duck_curve(k, tt)
            if p.get("only") and k not in p["only"]:   # a clip that should carry just these voices
                v = v * 0
            for mu in mutes:
                if mu["who"] == k and mu["from"] < ep0 + n / SR and mu["to"] > ep0:
                    v *= 1 - np.clip(np.minimum((tt - mu["from"]) / 0.03, (mu["to"] - tt) / 0.03), 0, 1)
            voices[k] = v
            seg += v
        i = int(round(ep0 * SR))
        if OMAR_LEGACY and ep0 < OMAR_MIC_START:
            m = ramp_mask(gw, ep0, n, 0.05)
            if m.any():
                # the call audio also carries the others (slightly late) -> duck it hard whenever they talk
                others = np.max([envelope_active(voices[q]) for q in PEOPLE if q != "omar"], axis=0)
                seg += ep_dn[i:i + n] * m * (1 - 0.9 * others) * duck_curve("omar", tt) * g_ep
        for label, t in snd_play:
            s0 = t - PRE
            smp = samples[label]
            a = int(round((s0 - ep0) * SR))
            lo, hi = max(a, 0), min(a + len(smp), n)
            if hi > lo:
                seg[lo:hi] += smp[lo - a: hi - a]
        # fade only at real jump cuts, never at camera switches inside continuous audio
        jump = prev_end is None or abs(prev_end - ep0) > 0.01
        if jump:
            seg[:fade] *= np.linspace(0, 1, fade)
            if pos >= fade:
                mix[pos - fade:pos] *= np.linspace(1, 0, fade)
        mix[pos:pos + n] = seg
        pos += n
        prev_end = ep0 + n / SR
    # music beds: a quiet original bed under a section (e.g. the hello intro), fading out into what follows
    for bed in EDL.get("music_beds", []):
        span = [(p["out"], p["out"] + p["frames"] / FPS) for p in pieces if p["section"] == bed["section"]]
        bf = os.path.join(PROJ, bed["file"])
        if not span or not os.path.exists(bf):
            continue
        a, b = min(x for x, _ in span), max(y for _, y in span) + bed.get("tail", 0.6)
        x = read_wav24(bf) if bf.endswith(".wav") else None
        if x is None:
            continue
        nb = min(int((b - a) * SR), len(x), len(mix) - int(a * SR))
        x = x[:nb].copy()
        x *= 10 ** ((TARGET + bed.get("db", -15) - 20 * np.log10(np.sqrt((x ** 2).mean()) + 1e-9)) / 20)
        fi, fo_ = int(bed.get("fade_in", 0.3) * SR), int(bed.get("fade_out", 0.8) * SR)
        x[:fi] *= np.linspace(0, 1, fi)
        x[-fo_:] *= np.linspace(1, 0, fo_)
        i0 = int(a * SR)
        mix[i0:i0 + nb] += x
        print(f"  music bed under '{bed['section']}': {a:.1f}-{a + nb / SR:.1f}s", flush=True)
    fo = int(1.0 * SR)
    ce = content_end if content_end is not None else len(mix)
    mix[ce - fo:ce] *= np.linspace(1, 0, fo)
    mix[ce:] = 0
    # ticks on text inserts / reveal stings (style-guide test): short, quiet, never long
    if events:
        tl = int(0.07 * SR)
        tt_ = np.arange(tl) / SR
        rng = np.random.default_rng(7)
        tick = (np.sin(2 * np.pi * 2400 * tt_) * np.exp(-tt_ / 0.009)
                + 0.35 * rng.standard_normal(tl) * np.exp(-tt_ / 0.003)).astype(np.float32)
        tick *= 10 ** ((TARGET - 2) / 20) / np.abs(tick).max()   # peak a little under speech level
        snd = {"tick": (tick, 0.0)}
        for lab in ("Ding", "Buzzer"):
            if lab in samples:
                snd[lab.lower()] = (samples[lab] * 0.6, PRE)
        for t, k in events:
            if k not in snd:
                continue
            x, pre = snd[k]
            i = int(round((t - pre) * SR))
            lo, hi = max(i, 0), min(i + len(x), len(mix))
            if hi > lo:
                mix[lo:hi] += x[lo - i: hi - i]
        print(f"  sound events: {sum(1 for _, k in events if k == 'tick')} ticks, "
              f"{sum(1 for _, k in events if k != 'tick')} reveal stings", flush=True)
    peak = np.abs(mix).max()
    if peak > 0.98:
        mix *= 0.98 / peak
    with wave.open(wavpath, "w") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((mix * 32767).astype(np.int16).tobytes())


def master(src_wav, out_path, lufs, codec_args):
    chain = "highpass=f=70,acompressor=threshold=-22dB:ratio=2.5:attack=8:release=160:makeup=2,"
    # measure, then apply a static gain + true-peak limiter (loudnorm's linear mode undershoots here)
    def measure(af):
        r = subprocess.run([FF, "-hide_banner", "-i", src_wav, "-af", af + "loudnorm=print_format=json", "-f", "null", "-"],
                           capture_output=True, text=True)
        return float(json.loads(r.stderr[r.stderr.rfind("{"): r.stderr.rfind("}") + 1])["input_i"])
    g = lufs + 1.0 - measure(chain)          # land ~1 LU hot, then loudnorm's dynamic mode trims to target with true-peak control
    pre = chain + f"volume={g:.2f}dB,"
    r = subprocess.run([FF, "-hide_banner", "-i", src_wav, "-af", pre + f"loudnorm=I={lufs}:TP=-2:LRA=11:print_format=json",
                        "-f", "null", "-"], capture_output=True, text=True)
    m = json.loads(r.stderr[r.stderr.rfind("{"): r.stderr.rfind("}") + 1])
    ln = (f"loudnorm=I={lufs}:TP=-2:LRA=11:measured_I={m['input_i']}:measured_TP={m['input_tp']}:"
          f"measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=false")
    tmp = out_path + ".master.wav"
    subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-y", "-i", src_wav, "-af", pre + ln + ",aresample=48000",
                    "-c:a", "pcm_s24le", tmp], check=True)
    # final trim: hit the target exactly while keeping true peak <= -1.5 dBTP
    r = subprocess.run([FF, "-hide_banner", "-i", tmp, "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True)
    summ = r.stderr[r.stderr.rfind("Summary:"):]
    I = float(summ.split("I:")[1].split("LUFS")[0])
    TP = float(summ.split("Peak:")[1].split("dBFS")[0])
    trim = min(lufs - I, -1.5 - TP)
    subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-y", "-i", tmp, "-af", f"volume={trim:.2f}dB",
                    "-ac", "2"] + codec_args + [out_path], check=True)
    os.remove(tmp)
    print(f"  {os.path.basename(out_path)}: {I:.1f} LUFS / {TP:.1f} dBTP -> trim {trim:+.2f} dB", flush=True)


# ---- main -------------------------------------------------------------------------------------
def fmt(t):
    t = int(round(t))
    return f"{t // 3600}:{t % 3600 // 60:02d}:{t % 60:02d}" if t >= 3600 else f"{t // 60}:{t % 60:02d}"


def main():
    global OMAR_TILE
    ap = argparse.ArgumentParser()
    ap.add_argument("--plan-only", action="store_true")
    ap.add_argument("--video-only", action="store_true")
    ap.add_argument("--jobs", type=int, default=4)
    args = ap.parse_args()
    if OMAR_LEGACY:
        OMAR_TILE = tuple(load_json(os.path.join(SCR, "omar_tile.json")))
    os.makedirs(WORK, exist_ok=True)
    os.makedirs(os.path.join(WORK, "pieces"), exist_ok=True)
    os.makedirs(os.path.join(WORK, "gfx"), exist_ok=True)
    os.makedirs(OUT, exist_ok=True)

    act = build_activity()
    ol = overlap_winners(act)
    print(f"  overlaps resolved: {len(ol)} (muted the filler/rambling side)", flush=True)
    a16 = os.path.join(SCR, "a16")
    mic_off = MIC_OFF or {"ahsan": AHSAN_MIC_OFF, "ahmad": 0.42, "omar": OMAR_MIC_START}
    mic_file = dict(TRACK)

    def off_at(p, t):
        """Mic->episode offset at episode time t (the call recording's latency shifted mid-episode)."""
        if MIC_OFF:
            return MIC_OFF[p]
        if p == "ahsan":
            return AHSAN_MIC_OFF
        if p == "ahmad":
            return 0.42 if t < 1360 else (0.04 if t < 2110 else -0.07)
        return 868.7 if t < 1360 else 868.33

    def energy_on_ep(p):
        raw = wav_energy_db(os.path.join(a16, mic_file[p] + ".wav"), 0.0)   # own clock
        t = np.arange(NSTEP) * STEP
        offs_ = np.array([off_at(p, x) for x in t])
        idx = np.round((t - offs_) / STEP).astype(int)
        out = np.full(NSTEP, -120.0)
        ok = (idx >= 0) & (idx < NSTEP)
        out[ok] = raw[idx[ok]]
        return out

    busy_p = {}
    edb = {p: energy_on_ep(p) + CFG.get("mic_level_db", {}).get(p, 0.0) for p in PEOPLE}
    EDB.update(edb)
    compute_duck(act)
    # whatever is fully ducked is silence as far as tightening is concerned (otherwise muting a rambling
    # line leaves a hole in the edit)
    ducked = {p: DUCK[p] < 0.5 for p in PEOPLE}
    rdb = EDL.get("reactions", {}).get("db", -40)
    for p in PEOPLE:      # voiced on own mic but no transcribed words nearby = laugh / reaction
        near_words = np.convolve(act[p].astype(int), np.ones(7, int), "same") > 0
        REACT[p] = (edb[p] > rdb) & ~near_words
    for p in PEOPLE:   # words padded +-0.2 s so soft word tails never land in a "gap"
        pad = EDL.get("word_pad_steps", 5)     # +-0.2 s around words by default
        bdb = EDL.get("busy_db", -47)
        # Whisper sometimes stretches a word over a long pause, so a word only counts where the mic has some sound
        busy_p[p] = ((np.convolve(act[p].astype(int), np.ones(pad, int), "same") > 0) & (edb[p] > bdb - 12)) | (edb[p] > bdb)
        busy_p[p] &= ~ducked[p]
        for mu in EDL.get("mute", []):    # muted speech is silence in the edit: don't leave a hole for it
            if mu["who"] == p:
                busy_p[p][int(mu["from"] / STEP) + 1: int(mu["to"] / STEP)] = False
        for ta, tb in EDL.get("tight_zones", []):
            i0_, i1_ = int(ta / STEP), int(tb / STEP)
            busy_p[p][i0_:i1_] = edb[p][i0_:i1_] > -45
    if EDL.get("cut_fillers"):
        # "um"/"uh" found in a verbatim transcript; the actual sound is located on that person's own mic
        # (isolated short voiced blip) and marked as silence for them, so tightening removes it.
        n_cut = 0
        for p in PEOPLE:
            js = os.path.join(SCR, "raw_verbatim", mic_file[p] + ".json")
            if not os.path.exists(js):
                continue
            e = edb[p] > -45
            base = 0.0 if p != "omar" else OMAR_MIC_START
            for seg in load_json(js)["segments"]:
                for w in seg.get("words", []):
                    if w["word"].strip().lower().strip(",.?!") not in ("um", "uh", "umm", "uhm", "uhh", "erm"):
                        continue
                    t = w["start"] + base
                    t = w["start"] + off_at(p, t)
                    i0, i1 = int((t - 0.6) / STEP), int((t + 0.9) / STEP)
                    best = None
                    k = i0
                    while k < i1:
                        if e[k]:
                            j = k
                            while j < NSTEP and e[j]:
                                j += 1
                            if best is None or abs((k + j) / 2 * STEP - t) < abs((best[0] + best[1]) / 2 * STEP - t):
                                best = (k, j)
                            k = j
                        else:
                            k += 1
                    if not best:
                        continue
                    k, j = best
                    if not (2 <= j - k <= 10):                      # 0.2-1.0 s long
                        continue
                    if e[max(k - 2, 0):k].any() or e[j:j + 2].any():  # needs >=0.2 s quiet either side
                        continue
                    busy_p[p][k:j] = False
                    n_cut += 1
        print(f"  fillers located and cut: {n_cut}", flush=True)
    busy = np.zeros(NSTEP, bool)
    for p in PEOPLE:
        busy |= busy_p[p]
    ep_db = wav_energy_db(os.path.join(a16, "episode.wav"), 0.0)
    tt_ep = np.arange(NSTEP) * STEP
    early = (tt_ep >= OMAR_JOINED) & (tt_ep < OMAR_MIC_START)   # only Omar's call-audio stretch, once he's on
    busy |= early & (ep_db > -36)
    sfx = sfx_windows()
    for a, b in sfx:
        busy[int(a / STEP): int(b / STEP) + 1] = True

    markers = load_json(os.path.join(PROJ, MARKERS))
    game_marks = sorted({round(m["t"] / 1000, 1) for m in markers if m["type"] == "game"})

    # graphics
    gfx = os.path.join(WORK, "gfx")
    cards = {}
    for sec in EDL["sections"]:
        c = sec.get("card")
        if c:
            pth = os.path.join(gfx, f"card_{sec['id']}.png")
            make_card(pth, c["kicker"], c["title"], c.get("sub"), c.get("lineup"))
            cards[sec["id"]] = pth
    tags = {}
    for t in EDL["name_tags"]:
        pth = os.path.join(gfx, f"tag_{t['who']}.png")
        tags[t["who"]] = (pth, make_tag(pth, t["text"]))
    gfx_items = []
    for n, g in enumerate(EDL.get("graphics", [])):
        pth = os.path.join(gfx, f"g{n}.png")
        if g["type"] == "banner":
            size = make_banner(pth, g["text"], g.get("sub"), g.get("big", False))
        elif g["type"] == "stack":
            size = make_stack(pth, g["rows"])
        elif g["type"] == "verdict":
            size = make_verdict(pth, g["text"], g["ok"])
        elif g["type"] == "board":
            size = make_board(pth, g)
        elif g["type"] == "hand_item":
            size = make_hand_item(pth, g)
        else:
            size = make_chip(pth, g["text"], g.get("style", "answer"))
        gfx_items.append((g, pth, size))

    # per-track mic energy (own clock, 10 Hz) for speaker-aware cut edges
    track_db = {p: wav_energy_db(os.path.join(a16, TRACK[p] + ".wav"), 0.0) for p in PEOPLE}
    track_db["callmix"] = ep_db
    for k_, lv in CFG.get("mic_level_db", {}).items():
        track_db[k_] = track_db[k_] + lv
    all_ranges = sorted((r[0], r[1]) for s in EDL["sections"] for r in s["ranges"])
    EDL.setdefault("mute", [])

    def talking(who, t, offs):
        if who == "omar" and t < OMAR_MIC_START:
            return ep_db[int(t / STEP)] > -36
        off = AHSAN_MIC_OFF if who == "ahsan" else offs[who]
        i = int((t - off) / STEP)
        return 0 <= i < NSTEP and track_db[who][i] > -45

    def edge_speaker(t0, t1, last):
        ws = [w for w in WORDS if t0 <= w["start"] < t1]
        if not ws:
            return None
        w = max(ws, key=lambda w: w["start"]) if last else min(ws, key=lambda w: w["start"])
        return w["speaker"].rstrip("*").lower()

    # plan
    pieces, chapters, out_t = [], [], 0.0
    shot_count = 0
    for sec in EDL["sections"]:
        game = bool(sec.get("game"))
        for ins in EDL.get("insert_clips", []):
            if ins["before_section"] == sec["id"]:
                fpath = os.path.join(PROJ, ins["file"])
                r = subprocess.run([FF, "-hide_banner", "-i", fpath], capture_output=True, text=True)
                hh, mm, ss = r.stderr.split("Duration: ")[1].split(",")[0].split(":")
                nfr = int(round((int(hh) * 3600 + int(mm) * 60 + float(ss)) * FPS))
                pieces.append({"ep": None, "frames": nfr, "layout": "clip", "file": fpath, "people": [], "offs": {},
                               "cx": {}, "zoom": (1, 1), "section": "clip", "out": out_t, "card": None,
                               "sec_start_out": out_t, "gain_db": ins.get("gain_db", 0.0)})
                out_t += nfr / FPS
        if sec.get("swipe_in") and pieces:
            # swipe transition: previous shot pushes away left, a yellow panel sweeps through, the next game's card lands
            nfr = int(round(EDL.get("swipe", {}).get("seconds", 0.6) * FPS))
            pieces.append({"ep": None, "frames": nfr, "layout": "swipe", "people": [], "offs": {}, "cx": {},
                           "zoom": (1, 1), "section": "swipe", "out": out_t, "card": None, "sec_start_out": out_t})
            out_t += nfr / FPS
        chapters.append((out_t, sec["chapter"]))
        sec_start_out = out_t
        for rng in sec["ranges"]:
            a, b = rng[0], rng[1]
            if pieces and any(abs(a - t) < 0.05 for t in EDL.get("round_swipes", [])):
                # new round / new question inside a game: same swipe + whoosh as between games
                sfr = int(round(EDL.get("swipe", {}).get("seconds", 0.6) * FPS))
                pieces.append({"ep": None, "frames": sfr, "layout": "swipe", "people": [], "offs": {}, "cx": {},
                               "zoom": (1, 1), "section": "swipe", "out": out_t, "card": None, "sec_start_out": out_t})
                out_t += sfr / FPS
            offs = ({k: MIC_OFF[k] for k in PEOPLE if k != "ahsan"} if MIC_OFF else
                    {"ahmad": range_offset("ahmad>episode", a, b, 0.42),
                     "omar": range_offset("omar2>episode", a, b, OMAR_MIC_START)})
            if len(rng) < 3 or rng[2] != "exact":
                # never start/end mid-word. Whisper's word times can run ~0.7 s early, so follow the edge
                # speaker's own mic until it goes quiet, and keep everyone else muted in the added bit.
                prev_end = max([e for s_, e in all_ranges if e <= a + 0.01] + [-1])
                next_start = min([s_ for s_, e in all_ranges if s_ >= b - 0.01 and (s_, e) != (rng[0], rng[1])] + [1e9])
                oa, ob = a, b
                who = edge_speaker(b - 2.0, b + 0.3, True)
                if who:
                    quiet, k = 0, 0
                    while k < 15 and b + STEP < next_start - 0.05:
                        if talking(who, b, offs):
                            quiet = 0
                        else:
                            quiet += 1
                            if quiet >= 3:      # 0.3 s of silence -> done
                                break
                        b += STEP
                        k += 1
                    b -= quiet * STEP
                else:
                    k = 0
                    while k < 6 and busy[int(b / STEP)] and b + STEP < next_start - 0.05:
                        b += STEP
                        k += 1
                who_a = edge_speaker(a - 0.3, a + 2.0, False)
                k = 0
                while k < 8 and a - STEP > prev_end + 0.05 and (talking(who_a, a, offs) if who_a else busy[int(a / STEP)]):
                    a -= STEP
                    k += 1
                for x0, x1, w_ in ((ob, b, who), (a, oa, who_a)):
                    if w_ and x1 - x0 > 0.05:
                        for q in PEOPLE:
                            if q != w_:
                                EDL["mute"].append({"who": q, "from": x0, "to": x1})
            fg = [] if sec["id"] == "cold" else EDL["force_game_screen"]
            shots = plan_shots(a, b, act, game, fg, game_marks if game else [], sec["id"])
            shot_count += len(shots)
            subs = tighten(a, b, busy)
            for s0, s1, lay, ppl in shots:
                sdur = s1 - s0
                zoom_total = min(0.07, 0.006 * sdur + 0.02)
                # one crop position per person per shot (median of 3 looks) so tiles never jitter mid-shot
                cxs = {}
                if lay in ("grid", "two", "board"):
                    for q in ppl:
                        got = [c for c in (face_cx(q, s0 + 0.3, offs), face_cx(q, (s0 + s1) / 2, offs),
                                           face_cx(q, s1 - 0.3, offs)) if c is not None]
                        cxs[q] = round(float(np.median(got)), 3) if got else 0.5
                    for oa, ob, ow, oc in EDL.get("cx_override", []):     # hand-framed crops (e.g. a hand in shot)
                        if ow in cxs and oa < s1 and ob > s0:
                            cxs[ow] = oc
                if lay == "lips":
                    # mouth position measured over all of Fast Money (per-frame detection is unreliable when
                    # people lean in), stored in edl.json as [x, y, zoom-window] fractions of the camera frame
                    fx, fy, fz = EDL["lips_frame"][ppl[0]]
                    bx = [b_ for b_ in (face_box(ppl[0], s0 + 0.3, offs), face_box(ppl[0], (s0 + s1) / 2, offs),
                                        face_box(ppl[0], s1 - 0.3, offs)) if b_ and b_[2] >= 0.3]
                    if len(bx) >= 2:   # trust per-shot detection only when it finds a real, full-size face
                        cx_, cy_, fh = (float(np.median([b_[i] for b_ in bx])) for i in range(3))
                        fx, fy, fz = cx_, cy_ + 0.26 * fh, 0.6
                    cxs["_lips"] = [round(fx, 3), round(fy, 3), fz]
                for u0, u1 in subs:
                    x0, x1 = max(s0, u0), min(s1, u1)
                    if x1 - x0 < 0.1:
                        continue
                    nfr = max(int(round((x1 - x0) * FPS)), 2)
                    pieces.append({"ep": x0, "frames": nfr, "layout": lay, "people": ppl, "offs": offs, "cx": cxs,
                                   "zoom": (1 + zoom_total * (x0 - s0) / sdur, 1 + zoom_total * (x1 - s0) / sdur),
                                   "section": sec["id"], "out": out_t, "card": cards.get(sec["id"]) if out_t - sec_start_out < 3 else None,
                                   "sec_start_out": sec_start_out})
                    out_t += nfr / FPS
        for sc in EDL.get("score_cards", []):
            if sc["after_section"] == sec["id"]:
                pth = os.path.join(WORK, "gfx", f"score_{sec['id']}.png")
                make_scorecard(pth, sc["title"], sc["scores"])
                nfr = int(round(sc.get("seconds", 4.0) * FPS))
                assets = make_score_panels(os.path.join(WORK, "gfx", f"score_{sec['id']}"), sc["title"], sc["scores"])
                so = {k: MIC_OFF.get(k, 0) for k in PEOPLE if k != "ahsan"}
                faces = {}
                for nm, _ in sc["scores"]:
                    k_ = nm.lower()
                    fm = sc.get("faces", {}).get(k_)
                    if fm is not None:
                        b_ = face_box(k_, fm + 1.0, so)
                        got = (fm, b_) if b_ else None
                    else:
                        got = pick_face_moment(k_, [tuple(r_[:2]) for r_ in sec["ranges"]], so)
                    if got:
                        f_, t_, kind_ = source_for(k_, got[0], so)
                        faces[k_] = (f_, t_, kind_, got[1])
                        print(f"  score card {sec['id']}: {k_} face from ep {got[0]:.1f}", flush=True)
                pieces.append({"ep": None, "frames": nfr, "layout": "scorecard", "people": [], "offs": {}, "cx": {},
                               "zoom": (1, 1), "section": "score", "out": out_t, "card": None, "sec_start_out": out_t,
                               "png": pth, "music": sc.get("music"), "sc_assets": assets, "faces": faces})
                out_t += nfr / FPS
        if sec.get("fade_out") and pieces:          # dip to black at the end of this section (e.g. into the animation)
            pieces[-1]["fade_to_black"] = True
            pieces[-1]["fade_len"] = float(sec["fade_out"])
    if EDL.get("end_card"):
        # content ends with a quick fade to the end screen (no fade-to-black); the card holds ~9 s
        ec = EDL["end_card"]
        pth = os.path.join(gfx, "endcard.png")
        make_endcard(pth, ec.get("title", "Thanks for watching"))
        pieces.append({"ep": None, "frames": int(ec.get("seconds", 9) * FPS), "layout": "endcard", "people": [],
                       "offs": {}, "cx": {}, "zoom": (1, 1), "section": "endcard", "out": out_t, "card": None,
                       "sec_start_out": out_t, "png": pth})
        out_t += pieces[-1]["frames"] / FPS
    else:
        pieces[-1]["fade_to_black"] = True

    # camera gaps (episode.json "cam_gaps", camera time): the recording has no frames there, so the
    # person is never on screen; split the piece and show whoever else is in the call instead
    def _gap_spans(q):
        sh = CFG.get("mic_off", {}).get(q, 0) + CFG.get("cam_off", {}).get(q, 0)
        spans = sorted((a + sh + 0.02, b + sh) for a, b in CFG.get("cam_gaps", {}).get(q, []))
        m = []
        for a, b in spans:                      # bridge gaps closer than 0.6 s: no flash cuts
            if m and a - m[-1][1] < 0.6:
                m[-1][1] = max(m[-1][1], b)
            else:
                m.append([a, b])
        return m
    GAPS = {q: _gap_spans(q) for q in CFG.get("cam_gaps", {})}

    def _in_gap(q, t):
        return any(a <= t < b for a, b in GAPS.get(q, []))

    def _swap(p, t):
        gone = [q for q in p["people"] if _in_gap(q, t)]
        if not gone:
            return p["layout"], p["people"]
        keep = [q for q in p["people"] if q not in gone]
        if p["layout"] == "board" and keep:
            return "board", keep
        if not keep:
            keep = [q for q in PEOPLE if not _in_gap(q, t) and available(q, t)][:1]
        if len(keep) == 1:
            return "solo", keep
        return ("two" if len(keep) == 2 else p["layout"]), keep

    if GAPS:
        fixed_pieces, out_t2, n_sw = [], 0.0, 0
        for p in pieces:
            if p["ep"] is None or not any(q in GAPS for q in p["people"]):
                fixed_pieces.append(p)
                continue
            e0, nfr = p["ep"], p["frames"]
            cuts = {0, nfr}
            for q in p["people"]:
                for a, b in GAPS.get(q, []):
                    for x in (a, b):
                        f = int(round((x - e0) * FPS))
                        if 0 < f < nfr:
                            cuts.add(f)
            cuts = sorted(cuts)
            # absorb slivers (<0.5 s) into the neighbour so nothing flashes
            segs = []
            for f0, f1 in zip(cuts, cuts[1:]):
                lay, ppl = _swap(p, e0 + (f0 + f1) / 2 / FPS)
                if segs and (segs[-1][2], segs[-1][3]) == (lay, ppl):
                    segs[-1][1] = f1
                else:
                    segs.append([f0, f1, lay, ppl])
            orig = (p["layout"], p["people"])
            for i in range(len(segs) - 1, -1, -1):
                if len(segs) > 1 and segs[i][1] - segs[i][0] < 0.5 * FPS:
                    j = i - 1 if i > 0 else 1
                    lo, hi = min(segs[i][0], segs[j][0]), max(segs[i][1], segs[j][1])
                    # the merged span keeps the swapped look if either side had a frozen camera
                    src = segs[i] if (segs[i][2], segs[i][3]) != orig else segs[j]
                    segs[j] = [lo, hi, src[2], src[3]]
                    segs.pop(i)
            z0, z1 = p["zoom"]
            for f0, f1, lay, ppl in segs:
                q = dict(p)
                q["ep"] = e0 + f0 / FPS
                q["frames"] = f1 - f0
                q["out"] = p["out"] + f0 / FPS
                q["zoom"] = (z0 + (z1 - z0) * f0 / nfr, z0 + (z1 - z0) * f1 / nfr)
                if (lay, ppl) != (p["layout"], p["people"]):
                    n_sw += 1
                    q["layout"], q["people"] = lay, ppl
                if f1 < nfr and p.get("fade_to_black"):
                    q["fade_to_black"] = False
                fixed_pieces.append(q)
        pieces[:] = fixed_pieces
        print(f"camera gaps: {n_sw} shot(s) moved off a frozen camera")

    # overlays per piece
    def tile_pos(p, who):
        lay = p["layout"]
        if lay == "solo" and p["people"] == [who]:
            return 64, 900
        if lay in ("grid", "two", "board") and who in p["people"]:
            tiles = {"grid": GRID_TILES, "board": BOARD_TILES}.get(lay, TWO_TILES)
            x, y, w, h = tiles[p["people"].index(who)]
            return x + 28, y + h - 84 - 28
        return None

    def hand_xy(p, who, nx, ny):
        """Screen position of a point given as a fraction of someone's camera frame, for this piece's crop."""
        lay = p["layout"]
        if lay == "solo" and p["people"] == [who]:
            z = (p["zoom"][0] + p["zoom"][1]) / 2
            ar = src_ar(source_for(who, p["ep"], p["offs"])[0])
            if ar >= 1.6:
                return nx * W * z - (W * z - W) / 2, ny * H * z - (H * z - H) * 0.4
            sh = W * z / ar
            y0 = min(max(sh * FACE_CY.get(who, 0.42) - H * 0.45, 0), sh - H)
            return nx * W * z - (W * z - W) / 2, ny * sh - y0
        if lay in ("grid", "two", "board") and who in p["people"]:
            tiles = {"grid": GRID_TILES, "board": BOARD_TILES}.get(lay, TWO_TILES)
            tx, ty, tw_, th_ = tiles[p["people"].index(who)]
            ar = src_ar(source_for(who, p["ep"], p["offs"])[0])
            cx = p.get("cx", {}).get(who, 0.5)
            sw, sh, x0, y0 = (two_frames(p) or {}).get(who) or cover(tw_, th_, ar, cx, FACE_CY.get(who) if ar < 1.6 else None)
            X = tx + nx * sw - x0
            if not (tx + 30 <= X <= tx + tw_ - 30):
                return None
            return X, ty + ny * sh - y0
        return None

    def chip_pos(p, who, slot, cw, ch):
        """Badge position: centred at the top of the person's picture, above the face (graphics carry a
        SHADOW_M transparent margin, so positions are offset by it)."""
        M = SHADOW_M
        lay = p["layout"]
        if lay == "solo" and p["people"] == [who]:
            x, y = (W - cw) // 2, 40 - M
        elif lay in ("grid", "two", "board") and who in p["people"]:
            tiles = {"grid": GRID_TILES, "board": BOARD_TILES}.get(lay, TWO_TILES)
            tx, ty, tw_, _ = tiles[p["people"].index(who)]
            x, y = tx + (tw_ - cw) // 2, ty + (16 if lay == "board" else 32) - M
        else:
            return None
        return x, y + slot * (ch - 2 * M + 12)

    tag_done = set()
    tag_windows = []
    for t in EDL["name_tags"]:
        for p in pieces:
            if p["ep"] is None:
                continue
            pe = p["ep"] + p["frames"] / FPS
            if pe <= t["at"] or t["who"] in tag_done or p["section"] == "cold":
                continue
            pos = tile_pos(p, t["who"])
            if pos:
                st = p["out"] + max(0, t["at"] - p["ep"])
                if p["card"] and st < p["sec_start_out"] + 2.8:   # don't stack a name tag on a title card
                    st = p["sec_start_out"] + 2.8
                tag_windows.append((t["who"], st, st + t["dur"]))
                tag_done.add(t["who"])
                break
    events_out = []        # (output time, sound) for ticks / reveal stings
    tick_on = EDL.get("ticks", False)
    for p in pieces:
        p0, p1 = p["out"], p["out"] + p["frames"] / FPS
        ovs = []
        if p["layout"] == "clip":
            p["overlays"] = []
            p["path"] = os.path.join(WORK, "pieces", "clip_" + hashlib.md5((p["file"] + str(os.path.getmtime(p["file"]))).encode()).hexdigest()[:10] + ".mp4")
            continue
        if p["layout"] == "swipe":
            p["overlays"] = []
            p["path"] = None
            continue
        if p["layout"] == "scorecard":
            p["overlays"] = []
            hk = hashlib.md5(open(p["png"], "rb").read() + json.dumps({k: [v[1], v[3]] for k, v in p.get("faces", {}).items()},
                             sort_keys=True).encode() + b"anim3").hexdigest()[:10]
            p["path"] = os.path.join(WORK, "pieces", "score3_" + hk + f"_{p['frames']}.mp4")
            continue
        if p["layout"] == "endcard":
            p["overlays"] = []
            p["path"] = os.path.join(WORK, "pieces", "endcard_" + hashlib.md5(p["png"].encode()).hexdigest()[:8]
                                     + f"_{p['frames']}.mp4")
            continue
        if p["card"]:
            card_len = next((s_["card"].get("seconds", 2.6) for s_ in EDL["sections"] if s_["id"] == p["section"]), 2.6)
            cs, ce = p["sec_start_out"], p["sec_start_out"] + card_len
            if cs < p1 and ce > p0:
                ovs.append({"png": p["card"], "x": 0, "y": 0, "a": cs - p0, "b": ce - p0,
                            "fade_in": None, "fade_out": (ce - 0.4 - p0) if ce - 0.4 > p0 else None})
        for who, ts, te in tag_windows:
            if ts < p1 and te > p0:
                pos = tile_pos(p, who)
                if pos:
                    ovs.append({"png": tags[who][0], "x": pos[0], "y": pos[1], "a": ts - p0, "b": te - p0,
                                "fade_in": (ts - p0) if ts >= p0 else None, "fade_out": None, "rise": ts >= p0})
                    if tick_on and ts >= p0:
                        events_out.append((ts, "tick"))
        pe0, pe1 = p["ep"], p["ep"] + p["frames"] / FPS
        for g, pth, (gw, gh) in gfx_items:
            if not (g["from"] < pe1 and g["to"] > pe0) or p["section"] == "cold":   # the hook stays clean
                continue
            if (p["layout"] == "game") != bool(g.get("on_game")):   # screen-recording snippets stay clean
                continue
            if g["type"] == "hand_item":
                hp = hand_xy(p, g["who"], g["nx"], g["ny"])
                if not hp:
                    continue
                x = hp[0] - gw // 2
                y = hp[1] - (gh - SHADOW_M if g.get("anchor", "bottom") == "bottom" else gh // 2)
            elif "pos" in g:
                x, y = g["pos"][0] - gw // 2, g["pos"][1] - SHADOW_M
            elif g["type"] in ("banner", "stack"):
                x, y = (W - gw) // 2, H - gh - EDL.get("banner_bottom", 120) + SHADOW_M
            else:
                pos = chip_pos(p, g["who"], 1 if g.get("style") == "imposter" else 0, gw, gh)
                if not pos:
                    continue
                x, y = pos
            a_, b_ = g["from"] - pe0, g["to"] - pe0
            # enter with a quick fade + small rise; leave with a clean cut (no exit fade)
            ovs.append({"png": pth, "x": int(x), "y": int(y), "a": a_, "b": b_,
                        "fade_in": a_ if a_ >= 0 and not g.get("static") else None, "fade_out": None,
                        "rise": a_ >= 0 and not g.get("static")})
            if a_ >= 0 and not g.get("static"):
                if g.get("sound"):
                    events_out.append((p0 + a_, g["sound"]))
                elif tick_on:
                    events_out.append((p0 + a_, "tick"))
        p["overlays"] = ovs
        if p["layout"] == "board":
            for sc_ in EDL.get("screens", []):
                if sc_["from"] <= p["ep"] + 0.05 and p["ep"] + p["frames"] / FPS <= sc_["to"] + 0.05:
                    p["screen"] = sc_
        spec = json.dumps({k: p[k] for k in ("ep", "frames", "layout", "people", "offs", "zoom", "overlays", "cx")}, sort_keys=True)
        spec += json.dumps(p.get("screen"), sort_keys=True) if p.get("screen") else ""
        # key on the graphics' pixels too, so a swapped image (e.g. real merch) re-renders its pieces
        spec += "".join(hashlib.md5(open(o["png"], "rb").read()).hexdigest()[:8] for o in ovs)
        spec += json.dumps(OMAR_TILE) + str(p.get("fade_to_black")) + str(p.get("fade_len", "")) + "v5-gameshow"
        spec += json.dumps(two_frames(p)) if p["layout"] == "two" else ""
        p["path"] = os.path.join(WORK, "pieces", hashlib.md5(spec.encode()).hexdigest()[:16] + ".mp4")

    from collections import Counter
    lc = Counter(p["layout"] for p in pieces)
    print(f"plan: {len(pieces)} pieces, {shot_count} shots, runtime {fmt(out_t)} | layouts {dict(lc)}", flush=True)
    for t, c in chapters:
        print(f"  {fmt(t)}  {c}")
    json.dump({"pieces": pieces, "chapters": chapters}, open(os.path.join(WORK, f"plan{VSUF}.json"), "w"), indent=0)
    with open(os.path.join(OUT, f"{EPNAME} - Chapters{VARIANT}.txt"), "w") as f:
        f.write("\n".join(f"{fmt(t)} {c}" for t, c in chapters) + "\n")
    if args.plan_only:
        return

    # render video pieces
    print("rendering video…", flush=True)
    done = 0
    with cf.ThreadPoolExecutor(args.jobs) as ex:
        for _ in ex.map(render_piece, [p for p in pieces if p["layout"] != "swipe"]):
            done += 1
            if done % 50 == 0:
                print(f"  {done}/{len(pieces)}", flush=True)
    for i, p in enumerate(pieces):
        if p["layout"] == "swipe":
            render_swipe(p, pieces[i - 1]["path"], pieces[i + 1]["path"])
    lst = os.path.join(WORK, f"concat{VSUF}.txt")
    with open(lst, "w") as f:
        f.writelines(f"file '{p['path']}'\n" for p in pieces)
    video = os.path.join(WORK, f"video{VSUF}.mp4")
    subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst,
                    "-c", "copy", video], check=True)
    if args.video_only:
        return

    # audio
    print("mixing audio…", flush=True)
    if not os.path.exists(os.path.join(SRC, "episode_audio_dn.wav")):
        subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-y", "-i", os.path.join(SRC, "episode_audio.wav"),
                        "-af", "highpass=f=90,afftdn=nr=14:nf=-38", "-c:a", "pcm_s16le",
                        os.path.join(SRC, "episode_audio_dn.wav")], check=True)
    mixwav = os.path.join(WORK, f"mix{VSUF}.wav")
    ev, last = [], -9
    for t, k in sorted(events_out):          # several badges landing together get one tick
        if k == "tick" and t - last < 0.12:
            continue
        ev.append((t, k))
        last = t if k == "tick" else last
    build_audio(pieces, act, sfx, mixwav, ev)
    print("mastering…", flush=True)
    vid_audio = os.path.join(WORK, f"audio_video{VSUF}.m4a")
    master(mixwav, vid_audio, -14, ["-c:a", "aac", "-b:a", "192k"])
    master(mixwav, os.path.join(OUT, f"{EPNAME} - Podcast{VARIANT}.mp3"), -16,
           ["-c:a", "libmp3lame", "-b:a", "160k", "-metadata", f"title={EPNAME}", "-metadata", "artist=Three Idiots"])
    # chapters metadata + mux
    meta = os.path.join(WORK, f"chapters{VSUF}.ffmeta")
    with open(meta, "w") as f:
        f.write(f";FFMETADATA1\ntitle=Three Idiots - {EPNAME}\n")
        ends = [t for t, _ in chapters[1:]] + [out_t]
        for (t, c), e in zip(chapters, ends):
            f.write(f"[CHAPTER]\nTIMEBASE=1/1000\nSTART={int(t * 1000)}\nEND={int(e * 1000)}\ntitle={c}\n")
    final = os.path.join(OUT, f"{EPNAME} - Final{VARIANT}.mp4")
    subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-y", "-i", video, "-i", vid_audio, "-i", meta,
                    "-map", "0:v", "-map", "1:a", "-map_metadata", "2", "-map_chapters", "2",
                    "-c", "copy", "-movflags", "+faststart", "-shortest", final], check=True)
    print("DONE", final, flush=True)


if __name__ == "__main__":
    main()
