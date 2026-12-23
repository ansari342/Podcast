"""Cut vertical (9:16) Shorts from an episode, reusing the main edit's sync, shot logic and audio mix.

Usage: tools/venv/bin/python edit/shorts.py [short-id ...]      (defaults to all in edit/shorts.json)
Output: output/shorts/Short <n> - <title>.mp4
Full-screen version (no band at the top; the video fills the frame and the text sits on it):
       SHORTS_MODE=full tools/venv/bin/python edit/shorts.py [short-id ...]  -> output/shorts/full-screen/
"""
# Safe zone (1080x1920): YouTube/IG overlay the top ~250 px (search, menu), the bottom ~420 px (title,
# channel, caption) and the right ~140 px (like/comment/share). Title box at y=300, context at y=440,
# captions sit 520 px above the bottom, all with 150 px side margins.
import concurrent.futures as cf, hashlib, itertools, json, os, re, subprocess, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build as B  # noqa: E402

PROJ, SCR, FF, FPS = B.PROJ, B.SCR, B.FF, B.FPS
VW, VH = 1080, 1920
HEAD = 600          # title band at the top: the video sits below it, so the title never covers a face
VHV = VH - HEAD     # height of the video area
CFG = json.load(open(os.path.join(HERE, "shorts.json")))
# "band": title/captions/graphics in a dark band above the video. "full": the video fills 1080x1920 and the text
# sits on top of it, over the upper part of the frame (Ep 4 faces: Omar's eyes ~y 760, Ahsan's ~1220 of 1920).
FULL = os.environ.get("SHORTS_MODE", "band") == "full"
TITLE_V, CAP_V = (150, 280) if FULL else (270, 410)     # ASS MarginV (top-aligned) of the title box and captions
MENU_MAXH = 330
# full-screen Shorts put the text where the faces aren't, shot by shot (Ep 4: "Dont cover faces when you can avoid
# it", "remove any unnecessary text, make it simpler"): see layout_text()
SAFE_TOP, SAFE_BOT = 130, 1500  # YouTube/IG cover the top ~120 px and the bottom ~420 px (channel, title, buttons)
TITLE_BOX = (128, 236)          # the yellow title box (MarginV 150) in full-screen Shorts
CAP_H, GAP = 92, 14             # one caption line; breathing room around faces and boxes
CAP_LOW = 1580                  # captions may go this low when a close-up leaves no room higher up
CALLOUT_MAX = 4.5               # a label stays up at most this long (the Short's last callout stays to its end)
OUTDIR = os.path.join(PROJ, "output", "shorts", *(["full-screen"] if FULL else []))
VP = os.path.join(B.WORK, "vpieces")
# which main-edit section each short lives in (so section-specific shot overrides like lip close-ups apply)
def SECTION_OF(a):
    """The main-edit section whose ranges are nearest a (section-specific shot overrides then apply)."""
    best = min(((min(abs(a - r[0]), abs(a - r[1])) if not (r[0] <= a <= r[1]) else 0, s["id"])
                for s in B.EDL["sections"] for r in s["ranges"]), default=(0, None))
    return best[1]


def off_at(p, t):
    if B.MIC_OFF:
        return B.MIC_OFF[p]
    if p == "ahsan":
        return B.AHSAN_MIC_OFF
    if p == "ahmad":
        return 0.42 if t < 1360 else (0.04 if t < 2110 else -0.07)
    return 868.7 if t < 1360 else 868.33


def busy_map(act):
    a16 = os.path.join(SCR, "a16")
    t = np.arange(B.NSTEP) * B.STEP
    busy = np.zeros(B.NSTEP, bool)
    voiced = {}
    mutes = B.EDL.get("mute", [])
    for p, f in B.TRACK.items():
        # judge pauses on what the Short actually plays: the de-rustled mic (a16/<who>_dr.wav, a 16 kHz copy of
        # voice_src) with this Short set's mutes applied. On the cleaned mic, Omar's jacket rustle counted as talk,
        # so those pauses weren't tightened and played as dead air once the rustle was removed (Ep 4: 13 gaps of
        # 0.6-2.9 s in 9 Shorts).
        dr = os.path.join(a16, f + "_dr.wav")
        raw = B.wav_energy_db(dr if os.path.exists(dr) else os.path.join(a16, f + ".wav"), 0.0) \
            + B.CFG.get("mic_level_db", {}).get(p, 0.0)
        idx = np.round((t - np.array([off_at(p, x) for x in t])) / B.STEP).astype(int)
        e = np.full(B.NSTEP, -120.0)
        ok = (idx >= 0) & (idx < B.NSTEP)
        e[ok] = raw[idx[ok]]
        for m in mutes:
            if m["who"] == p:
                e[max(int(m["from"] / B.STEP), 0):max(int(m["to"] / B.STEP) + 1, 0)] = -120.0
        bdb = B.EDL.get("busy_db", -47)
        busy |= ((np.convolve(act[p].astype(int), np.ones(5, int), "same") > 0) & (e > bdb - 12)) | (e > bdb)
        voiced[p] = e > -42
    ep_db = B.wav_energy_db(os.path.join(a16, "episode.wav"), 0.0)
    early = (t >= B.OMAR_JOINED) & (t < B.OMAR_MIC_START)
    if B.OMAR_LEGACY:
        voiced["omar"] = np.where(early, ep_db > -34, voiced["omar"])
    busy_map.voiced = voiced
    busy |= (t >= B.OMAR_JOINED) & (t < B.OMAR_MIC_START) & (ep_db > -36)
    for a, b in B.sfx_windows():
        busy[int(a / B.STEP): int(b / B.STEP) + 1] = True
    return busy


def ep_to_out(pieces, t):
    """Episode-clock time -> time inside the Short (snaps to the next piece if t falls in a cut)."""
    for p in pieces:
        e = p["ep"] + p["frames"] / FPS
        if t < e:
            return p["out"] + max(t - p["ep"], 0)
    return pieces[-1]["out"] + pieces[-1]["frames"] / FPS


def plan_short(sh, act, busy, game_marks):
    pieces, out_t = [], 0.0
    if sh.get("hold"):                 # [[ep_from, ep_to], ...]: silent but on purpose (a gesture), never tightened
        busy = busy.copy()
        for h0, h1 in sh["hold"]:
            busy[int(h0 / B.STEP):int(h1 / B.STEP) + 1] = True
    rngs = [(r[0], r[1]) for r in sh["ranges"]]
    for rng in sh["ranges"]:
        a, b = rng[0], rng[1]
        if "exact" not in rng[2:]:   # don't start/end mid-word (but never into a neighbouring range)
            prev_end = max([e for s, e in rngs if e <= a + 0.01] + [-1])
            next_start = min([s for s, e in rngs if s >= b - 0.01 and (s, e) != (rng[0], rng[1])] + [1e9])
            k = 0
            while k < 6 and busy[int(a / B.STEP)] and a - B.STEP > prev_end + 0.05:
                a -= B.STEP
                k += 1
            k = 0
            while k < 10 and busy[int(b / B.STEP)] and b + B.STEP < next_start - 0.05:
                b += B.STEP
                k += 1
        offs = ({k: B.MIC_OFF[k] for k in B.PEOPLE if k != "ahsan"} if B.MIC_OFF else
                {"ahmad": B.range_offset("ahmad>episode", a, b, 0.42),
                 "omar": B.range_offset("omar2>episode", a, b, B.OMAR_MIC_START)})
        sec = SECTION_OF(rng[0])
        game = any(s["id"] == sec and s.get("game") for s in B.EDL["sections"])
        shots = B.plan_shots(a, b, act, game, B.EDL["force_game_screen"], game_marks if game else [], sec)
        subs = B.tighten(a, b, busy)
        for s0, s1, lay, ppl in shots:
            if lay == "game":
                lay, ppl = "grid", [p for p in B.PEOPLE if B.available(p, s0)]
            cxs = {}
            for q in ppl:
                got = [c for c in (B.face_cx(q, s0 + 0.3, offs), B.face_cx(q, (s0 + s1) / 2, offs),
                                   B.face_cx(q, s1 - 0.3, offs)) if c is not None]
                cxs[q] = round(float(np.median(got)), 3) if got else 0.5
            if lay == "lips":
                fx, fy, fz = B.EDL["lips_frame"][ppl[0]]
                bx = [x for x in (B.face_box(ppl[0], s0 + 0.3, offs), B.face_box(ppl[0], s1 - 0.3, offs)) if x and x[2] >= 0.3]
                if len(bx) >= 2:
                    fx, fy, fz = float(np.median([x[0] for x in bx])), float(np.median([x[1] + 0.26 * x[2] for x in bx])), 0.6
                cxs["_lips"] = [round(fx, 3), round(fy, 3), fz]
            for u0, u1 in subs:
                x0, x1 = max(s0, u0), min(s1, u1)
                if x1 - x0 < 0.1:
                    continue
                nfr = max(int(round((x1 - x0) * FPS)), 2)
                opts = next((x for x in rng[2:] if isinstance(x, dict)), {})
                pieces.append({"only": opts.get("only"), "exact": "exact" in rng[2:],
                               "ep": x0, "frames": nfr, "layout": lay, "people": ppl, "offs": offs, "cx": cxs,
                               "out": out_t, "section": sec})
                out_t += nfr / FPS
    if sh.get("style", CFG.get("style", "speaker")) == "speaker":
        pieces = speaker_cut(pieces, act)
    if sh.get("force_face"):
        pieces = force_face(pieces, sh["force_face"])
    if sh.get("wide"):
        pieces = wide_shots(pieces, sh["wide"])
    return pieces, out_t


def wide_shots(pieces, spans):
    """shorts.json "wide": [[ep_from, ep_to, who, cx, zw], ...] -> a zoomed-out shot of that person there: a slice of
    their camera zw of its width (centred at cx, full height) fit to the Short's width over a blurred copy of the
    frame, so a hand held up beside the face stays in the picture (Ep 4 "How do you hold up 3?": both of them hold
    the gesture at the left of their camera, and the face-following 9:16 crop cut it off). Text treats the whole
    picture as a face, so title, captions and labels go in the blurred bands above and below it."""
    out = []
    for p in pieces:
        e0, nfr = p["ep"], p["frames"]
        cuts = {0, nfr}
        for a, b, *_ in spans:
            for x in (a, b):
                f = int(round((x - e0) * FPS))
                if 0 < f < nfr:
                    cuts.add(f)
        cuts = sorted(cuts)
        for f0, f1 in zip(cuts, cuts[1:]):
            q = dict(p)
            q["ep"], q["frames"], q["out"] = e0 + f0 / FPS, f1 - f0, p["out"] + f0 / FPS
            mid = q["ep"] + (f1 - f0) / 2 / FPS
            for a, b, who, cxw, zw in spans:
                if a <= mid < b:
                    q["layout"], q["people"], q["cx"] = "wide", [who], dict(p["cx"], _wide=[cxw, zw])
            last = out[-1] if out else None
            if last and last["people"] == q["people"] and last["layout"] == q["layout"] and last["cx"] == q["cx"] \
                    and last.get("only") == q.get("only") and abs(last["ep"] + last["frames"] / FPS - q["ep"]) < 1e-3:
                last["frames"] += q["frames"]
            else:
                out.append(q)
    return out


def force_face(pieces, spans):
    """shorts.json "force_face": [[ep_from, ep_to, who], ...] -> that person full screen there, e.g. a one-word
    answer too short for the speaker cut, or a reaction when the score lands. Frame counts don't change."""
    out = []
    for p in pieces:
        e0, nfr = p["ep"], p["frames"]
        cuts = {0, nfr}
        for a, b, _ in spans:
            for x in (a, b):
                f = int(round((x - e0) * FPS))
                if 0 < f < nfr:
                    cuts.add(f)
        cuts = sorted(cuts)
        for f0, f1 in zip(cuts, cuts[1:]):
            q = dict(p)
            q["ep"], q["frames"], q["out"] = e0 + f0 / FPS, f1 - f0, p["out"] + f0 / FPS
            mid = q["ep"] + (f1 - f0) / 2 / FPS
            for a, b, who in spans:
                if a <= mid < b:
                    q["layout"], q["people"] = "solo", [who]
            if out and out[-1]["people"] == q["people"] and out[-1]["layout"] == q["layout"] \
                    and abs(out[-1]["ep"] + out[-1]["frames"] / FPS - q["ep"]) < 1e-3:
                out[-1]["frames"] += q["frames"]
            else:
                out.append(q)
    return out



def _muted(q, t):
    return any(m["who"] == q and m["from"] <= t <= m["to"] for m in B.EDL.get("mute", []))

def speaker_cut(pieces, act, min_shot=0.6):
    """House Shorts style (reference: Ahsan's Fast Money pick): one face full screen at a time, hard cut
    to whoever is talking. Splits every grid/two-shot piece at speaker turns; mouth close-ups stay as they are.
    A run shorter than min_shot joins the shot before it (no flicker on a one-word 'yeah')."""
    out = []
    for p in pieces:
        ppl = [q for q in p["people"] if q in act]
        if p["layout"] == "lips" or len(ppl) < 2:
            if p["layout"] != "lips" and ppl:
                p = dict(p, layout="solo", people=ppl[:1])
            out.append(p)
            continue
        n = p["frames"]
        who = []
        cur = out[-1]["people"][0] if out and out[-1]["layout"] == "solo" and out[-1]["people"][0] in ppl else ppl[0]
        for f in range(n):
            i = min(int((p["ep"] + f / FPS) / B.STEP), B.NSTEP - 1)
            talking = [q for q in ppl if act[q][i] and not _muted(q, p["ep"] + f / FPS)]   # muted lines never get the shot
            if talking and cur not in talking:
                cur = talking[0]
            who.append(cur)
        runs, s = [], 0
        for f in range(1, n + 1):
            if f == n or who[f] != who[s]:
                runs.append([who[s], s, f])
                s = f
        merged = []
        for r in runs:
            if merged and ((r[2] - r[1]) / FPS < min_shot or merged[-1][0] == r[0]):
                merged[-1][2] = r[2]
            else:
                merged.append(r)
        if len(merged) > 1 and (merged[0][2] - merged[0][1]) / FPS < min_shot:
            merged[1][1] = 0
            merged.pop(0)
        for q, f0, f1 in merged:
            out.append(dict(p, layout="solo", people=[q], ep=p["ep"] + f0 / FPS, frames=f1 - f0,
                            out=p["out"] + f0 / FPS, cx={q: p["cx"].get(q, 0.5)}))
    return out



def vtile(label, kind, tw, th, cx, out, ar=16 / 9, cy=None, pan=None):
    if kind in ("omar_tile", "omar_strip"):
        x, y, w, h = B.OMAR_TILE if kind == "omar_tile" else B.OMAR_STRIP
        return (f"[{label}]setpts=PTS-STARTPTS,crop={w}:{h}:{x}:{y},scale={tw}:{th}:force_original_aspect_ratio=increase,"
                f"crop={tw}:{th},setsar=1[{out}]")
    sw, sh, x, y = B.cover(tw, th, ar, cx, cy)      # any camera aspect (Ep 4 Ahsan: 4:3), cropped around the face
    pre = "hflip," if kind == "cam_flip" else ""
    if pan:                                          # crop that follows the face (follow_pan keyframes)
        x = f"'{pan_expr(pan)}'"
    return f"[{label}]setpts=PTS-STARTPTS,{pre}scale={sw}:{sh}:flags=lanczos,crop={tw}:{th}:{x}:{y},setsar=1[{out}]"


_TRACKS = {}


def face_track(f):
    """Per-frame face boxes of a camera file, from edit/facetrack.py (Apple Vision), or None if not built."""
    k = os.path.basename(f)[:-4]
    if k not in _TRACKS:
        p = os.path.join(PROJ, "edit", "work", f"facetrack_{k}.json")
        _TRACKS[k] = json.load(open(p)) if os.path.exists(p) else None
    return _TRACKS[k]


def _rdp(ts, xs, eps):
    """Indices of the keyframes a piecewise-linear path needs to stay within eps px (Ramer-Douglas-Peucker)."""
    keep, stack = {0, len(ts) - 1}, [(0, len(ts) - 1)]
    while stack:
        a, b = stack.pop()
        if b - a < 2:
            continue
        seg = xs[a] + (xs[b] - xs[a]) * (ts[a + 1:b] - ts[a]) / (ts[b] - ts[a])
        err = np.abs(xs[a + 1:b] - seg)
        m = int(np.argmax(err))
        if err[m] > eps:
            keep.add(a + 1 + m)
            stack += [(a, a + 1 + m), (a + 1 + m, b)]
    return sorted(keep)


def follow_pan(f, t0, dur, kind, tw, th, ar, cx, cy):
    """A crop that follows the face, like a camera operator: it holds still while the face stays near the
    middle and pans smoothly (at most one frame width a second) when the person leans toward an edge.
    Returns crop-x keyframes [(t, x_px), ...] on the piece clock, or None when the static crop at cx
    already keeps the face well inside (so those pieces render exactly as before)."""
    tr = face_track(f)
    if not tr:
        return None
    sw, _, x_static, _ = B.cover(tw, th, ar, cx, cy)
    hw = tw / (2 * sw)                               # half the visible width, as a fraction of the camera width
    fps, n = tr["fps"], len(tr["cx"])
    i0, i1 = max(int((t0 - 0.6) * fps), 0), min(int((t0 + dur + 0.6) * fps) + 1, n)
    if i1 - i0 < 3:
        return None
    flip = kind == "cam_flip"
    raw = tr["cx"][i0:i1]
    known = [(j, (1 - v) if flip else v) for j, v in enumerate(raw) if v is not None]
    if len(known) < max(3, 0.3 * len(raw)):
        return None                                  # face mostly not found here: keep the static crop
    js, vs = zip(*known)
    g = np.interp(np.arange(len(raw)), js, vs)       # fill the misses (holds the ends)
    g = np.array([np.median(g[max(j - 3, 0): j + 4]) for j in range(len(g))])     # 1.4 s median: no detector jitter
    fws = [w for w in tr["fw"][i0:i1] if w]
    margin = max(hw - float(np.median(fws)) / 2, 0.02)   # how far the face centre can move before an edge cuts it
    # calm camera: ignore small sways (dead zone), re-centre when the face nears an edge, pan at most
    # 0.6 frame widths a second, and hold at least 0.8 s between moves unless the face is actually being cut
    trig, stop, vmax, hold = 0.75 * margin, 0.2 * margin, 0.6 * 2 * hw / fps, int(0.8 * fps)
    j0 = min(max(int(round((t0 - i0 / fps) * fps)), 0), len(g) - 1)
    first = float(np.median(g[j0: j0 + 4]))
    c = cx if abs(first - cx) <= trig else first
    path, moving, rest = [], False, hold
    for v in g:
        d = v - c
        rest += 1
        if not moving and (abs(d) > margin or (abs(d) > trig and rest >= hold)):
            moving = True
        if moving:
            c += max(min(d, vmax), -vmax)
            if abs(v - c) <= stop:
                moving, rest = False, 0
        path.append(min(max(c, hw), 1 - hw))
    k = np.array([1, 2, 3, 4, 3, 2, 1], float)
    sm = np.convolve(np.pad(np.array(path), 3, mode="edge"), k / k.sum(), mode="valid")   # ease in and out
    xs = np.clip(sm * sw - tw / 2, 0, sw - tw)
    ts = (np.arange(len(raw)) + i0) / fps - t0       # piece clock
    sel = (ts >= -0.4) & (ts <= dur + 0.4)
    ts, xs = ts[sel], xs[sel]
    if len(xs) < 2 or (xs.max() - xs.min() < 6 and abs(float(np.median(xs)) - x_static) < 12):
        return None
    if xs.max() - xs.min() < 6:
        return [(0.0, int(round(float(np.median(xs)))))]
    return [(round(float(ts[i]), 3), int(round(float(xs[i])))) for i in _rdp(ts, xs, 3.0)]


def pan_expr(keys):
    """ffmpeg expression in t for a piecewise-linear crop x through the keyframes (held before/after)."""
    if len(keys) == 1:
        return str(keys[0][1])
    e = str(keys[-1][1])
    for (ta, xa), (tb, xb) in reversed(list(zip(keys[:-1], keys[1:]))):
        e = f"if(lt(t,{tb}),{xa}+({xb - xa})*(t-({ta}))/{tb - ta:.3f},{e})"
    return f"if(lt(t,{keys[0][0]}),{keys[0][1]},{e})"


def arcy(f, who):
    """(aspect, face-centre height) of a camera file, for vtile: 4:3 cameras crop around the face."""
    ar = B.src_ar(f) if os.path.exists(f) else 16 / 9
    return ar, (B.FACE_CY.get(who) if ar < 1.6 else None)


def render_vpiece(job):
    VHV = job.get("vhv", VH - HEAD)     # video height under the title band (a Short can ask for a taller band)
    lay, ppl = job["layout"], job["people"]
    pan = None
    if lay not in ("lips", "wide") and not (lay == "board" and len(ppl) == 3) and (lay == "solo" or len(ppl) == 1):
        f, t, kind = B.source_for(ppl[0], job["ep"], job["offs"])
        ar, cy = arcy(f, ppl[0])
        pan = follow_pan(f, t, job["frames"] / FPS, kind, VW, VHV, ar, job["cx"].get(ppl[0], 0.5), cy)
    spec = json.dumps({k: job[k] for k in ("ep", "frames", "layout", "people", "offs", "cx")}, sort_keys=True) + ("v3-board" if job["layout"] == "board" else "v2") + f"-head{VH - VHV}" + (f"-pan{pan}" if pan else "")
    job["pan"] = pan
    if pan and os.environ.get("PAN_LOG"):           # debugging: where the crop follows a face
        with open(os.environ["PAN_LOG"], "a") as fh:
            fh.write(json.dumps({"ep": job["ep"], "dur": job["frames"] / FPS, "who": ppl[0], "vhv": VHV, "pan": pan}) + "\n")
    path = os.path.join(VP, hashlib.md5(spec.encode()).hexdigest()[:16] + ".mp4")
    job["path"] = path
    if os.path.exists(path) and os.path.getsize(path) > 1000:
        return path
    dur = job["frames"] / FPS
    import threading
    tmp = f"{path}.{threading.get_ident()}.tmp.mp4"   # two Shorts can share a piece: never share the temp file
    inputs, chains = [], []

    def add(f, t):
        inputs.extend(["-ss", f"{max(t, 0):.3f}", "-t", f"{dur + 0.5:.3f}", "-i", f])
        return len(inputs) // 6 - 1

    if lay == "lips":
        f, t, kind = B.source_for(ppl[0], job["ep"], job["offs"])
        k = add(f, t)
        cx, my, z = job["cx"]["_lips"]
        # 9:16 window whose height is z of the (16:9) frame -> width fraction = z * (9/16) * (9/16)
        zh, zw = z, z * (VW / VHV) * (9 / 16)
        x0, y0 = min(max(cx - zw / 2, 0), 1 - zw), min(max(my - zh / 2, 0), 1 - zh)
        flip = "hflip," if kind == "cam_flip" else ""
        chains.append(f"[{k}:v]{flip}crop=iw*{zw:.4f}:ih*{zh:.4f}:iw*{x0:.4f}:ih*{y0:.4f},scale={VW}:{VHV}:flags=lanczos,setsar=1[base]")
    elif lay == "wide":
        f, t, kind = B.source_for(ppl[0], job["ep"], job["offs"])
        k = add(f, t)
        cxw, zw = job["cx"]["_wide"]
        ar, _ = arcy(f, ppl[0])
        x0 = min(max(cxw - zw / 2, 0), 1 - zw)
        fh = min(int(round(VW / (zw * ar) / 2)) * 2, VHV)
        flip = "hflip," if kind == "cam_flip" else ""
        chains.append(f"[{k}:v]{flip}split[w0][w1]")
        chains.append(f"[w0]scale={VW}:{VHV}:force_original_aspect_ratio=increase,crop={VW}:{VHV},gblur=sigma=40,"
                      f"eq=brightness=-0.12:saturation=0.8,setsar=1[wbg]")
        chains.append(f"[w1]crop=iw*{zw:.4f}:ih:iw*{x0:.4f}:0,scale={VW}:{fh}:flags=lanczos,setsar=1[wfg]")
        chains.append(f"[wbg][wfg]overlay=0:{(VHV - fh) // 2}[base]")
    elif lay == "board" and len(ppl) == 3:
        # lip-reading layout: the asker big on top (the answer board sits over his lower half),
        # the two guessers side by side underneath - every face stays on screen
        th = VHV // 2
        chains.append(f"color=c=0x111214:s={VW}x{VHV}:r={FPS}:d={dur + 0.5:.3f}[bg0]")
        asker = ppl[0]
        rest = [q for q in ppl if q != asker]
        f, t, kind = B.source_for(asker, job["ep"], job["offs"])
        k = add(f, t)
        chains.append(vtile(f"{k}:v", kind, VW, th - 4, job["cx"].get(asker, 0.5), "t0", *arcy(f, asker)))
        chains.append("[bg0][t0]overlay=0:0[bg1]")
        for n, q in enumerate(rest):
            f, t, kind = B.source_for(q, job["ep"], job["offs"])
            k = add(f, t)
            chains.append(vtile(f"{k}:v", kind, VW // 2 - (2 if n == 0 else 0), th, job["cx"].get(q, 0.5), f"t{n + 1}", *arcy(f, q)))
            chains.append(f"[bg{n + 1}][t{n + 1}]overlay={n * (VW // 2 + 2)}:{th}[bg{n + 2}]")
        chains.append(f"[bg{len(rest) + 1}]null[base]")
    elif lay == "solo" or len(ppl) == 1:
        f, t, kind = B.source_for(ppl[0], job["ep"], job["offs"])
        k = add(f, t)
        chains.append(vtile(f"{k}:v", kind, VW, VHV, job["cx"].get(ppl[0], 0.5), "base", *arcy(f, ppl[0]), pan=pan))
    else:
        rows = len(ppl)
        th = VHV // rows
        chains.append(f"color=c=0x111214:s={VW}x{VHV}:r={FPS}:d={dur + 0.5:.3f}[bg0]")
        cur = "bg0"
        for n, p in enumerate(ppl):
            f, t, kind = B.source_for(p, job["ep"], job["offs"])
            k = add(f, t)
            chains.append(vtile(f"{k}:v", kind, VW, th - (4 if n < rows - 1 else 0), job["cx"].get(p, 0.5), f"t{n}", *arcy(f, p)))
            chains.append(f"[{cur}][t{n}]overlay=0:{n * th}[bg{n + 1}]")
            cur = f"bg{n + 1}"
        chains.append(f"[{cur}]null[base]")
    chains.append(f"[base]fps={FPS},format=yuv420p[v]")
    r = subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-y"] + inputs +
                       ["-filter_complex", ";".join(chains), "-map", "[v]", "-frames:v", str(job["frames"]),
                        "-c:v", "h264_videotoolbox", "-b:v", "12M", "-g", "60", "-an", tmp],
                       capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr[-2000:])
    os.replace(tmp, path)
    return path


def make_fm_board(path, g):
    """Compact Fast Money board for a 1080-wide Short: one line per question (short label | answer | points),
    the current question in yellow, an optional TOTAL row. Space for the total is always reserved so the
    board never changes size between states."""
    from PIL import Image, ImageDraw
    # full-screen Shorts get a compact board (it sits over the video, above the face)
    W_, PAD, PILL, RH, GAP, TR = (1000, 12, 44, 52, 10, 52) if FULL else (1000, 18, 58, 74, 14, 64)
    H_ = PAD + PILL + GAP + 5 * RH + 8 + TR + PAD
    im = Image.new("RGBA", (W_, H_), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([0, 0, W_ - 1, H_ - 1 - (0 if g.get("total") else TR + 8)], 26 if not FULL else 20, fill=(20, 21, 26, 245))
    fk = B.gfont(26 if FULL else 32)
    kick = g.get("title", "FAST MONEY")
    kw = B.spaced_len(d, kick, fk, 5)
    d.rounded_rectangle([(W_ - kw) / 2 - 26, PAD, (W_ + kw) / 2 + 26, PAD + PILL], PILL // 2, fill=B.YELLOW + (255,))
    B.spaced(d, ((W_ - kw) / 2, PAD + (6 if FULL else 9)), kick, fk, B.INK + (255,), 5)
    t0, t1 = PAD + PILL + GAP, PAD + PILL + GAP + 5 * RH
    grad = Image.new("RGBA", (W_ - 36, t1 - t0))
    gd = ImageDraw.Draw(grad)
    for yy in range(t1 - t0):
        f_ = yy / (t1 - t0)
        gd.line([(0, yy), (W_, yy)], fill=(int(38 - 16 * f_), int(84 - 32 * f_), int(205 - 60 * f_), 255))
    m = Image.new("L", grad.size, 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, grad.size[0] - 1, grad.size[1] - 1], 18, fill=255)
    im.paste(grad, (18, t0), m)
    d = ImageDraw.Draw(im)
    fl, fa, fp = (B.gfont(25), B.gfont(33), B.gfont(35)) if FULL else (B.gfont(27), B.gfont(38), B.gfont(40))
    xa0, xa1, xp0, xp1 = 330, 800, 814, 964
    for i, (label, ans, pts) in enumerate(g["rows"]):
        y = t0 + i * RH
        cur = g.get("current") == i
        col = B.YELLOW if cur else (225, 232, 255)
        txt = f"{i + 1}. {label}" if label else f"{i + 1}."
        tw, th, l, t = B._text_box(d, fl, txt)
        d.text((40 - l, y + (RH - th) / 2 - t), txt, font=fl, fill=(col if label else (150, 170, 225)) + (255,))
        by0, by1 = (y + 6, y + RH - 6) if FULL else (y + 9, y + RH - 9)
        for (x0, x1), val, f_, ink in (((xa0, xa1), ans, fa, (255, 255, 255)), ((xp0, xp1), pts, fp, B.YELLOW)):
            d.rounded_rectangle([x0, by0, x1, by1], 10, fill=(6, 6, 8, 255) if label else (10, 18, 50, 200),
                                outline=B.YELLOW + (255,) if cur else None, width=4 if cur else 0)
            if val:
                tw, th, l, t = B._text_box(d, f_, val)
                cx = x0 + 20 - l if x1 - x0 > 200 else (x0 + x1 - tw) / 2 - l
                d.text((cx, by0 + (by1 - by0 - th) / 2 - t), val, font=f_, fill=ink + (255,))
    if g.get("total"):
        y0 = t1 + 8
        ft = B.gfont(35 if FULL else 40)
        lab = g.get("total_label", "TOTAL")
        tw, th, l, t = B._text_box(d, ft, lab)
        d.text((xp0 - 24 - tw - l, y0 + (TR - th) / 2 - t), lab, font=ft, fill=(255, 255, 255, 255))
        d.rounded_rectangle([xp0, y0 + 4, xp1, y0 + TR - 4], 12, fill=B.YELLOW + (255,))
        tw, th, l, t = B._text_box(d, ft, g["total"])
        d.text(((xp0 + xp1 - tw) / 2 - l, y0 + 4 + (TR - 8 - th) / 2 - t), g["total"], font=ft, fill=B.INK + (255,))
    im.save(path)
    return im.size


def make_callout(path, g):
    """Big stacked game-show text for one or two items (the look of thefrdishow's "I can name / 1 /
    Christmas Movie"): a small yellow line over a big white line, thick black outline, soft drop shadow,
    optional drawn referee card. It sits in the band above the video, so it never covers a face.
    g["lines"]: [[text, kind(, font size)], ...], kind = small (yellow) | big (white) | red | gold (big yellow).
    g["card"]: "yellow" | "red" draws a referee card beside the big line. Returns the RGBA image."""
    from PIL import Image, ImageDraw, ImageFilter
    MAXW = int(g.get("max_w", 880))
    size_of = {"small": 60, "red": 60, "big": 150, "gold": 150, "bigred": 150}
    if FULL:                                   # over the video: a bit smaller, so it fits between title and face
        size_of = {k: int(v * 0.8) for k, v in size_of.items()}
    col_of = {"small": B.YELLOW, "red": (255, 78, 78), "big": (255, 255, 255), "gold": B.YELLOW, "bigred": (255, 78, 78)}
    card = g.get("card")
    probe = ImageDraw.Draw(Image.new("RGBA", (8, 8)))
    rows = []
    for ln in g["lines"]:
        text, kind = ln[0], ln[1]
        size = ln[2] if len(ln) > 2 else size_of[kind]
        if kind in ("big", "gold", "bigred") and len(text) <= 3 and len(ln) < 3:
            size = 144 if FULL else 180    # a lone number ($15, 9, 8) goes giant, like the example's "1"
        room = MAXW - (int(size * 0.95) if card and kind in ("big", "gold") else 0)
        while True:
            f = B.gfont(size)
            sw = max(int(size * 0.09), 5)
            l, t, r, b = probe.textbbox((0, 0), text, font=f, stroke_width=sw)
            if r - l <= room or size <= 40:
                break
            size -= 4
        rows.append((text, f, sw, col_of[kind], (l, t, r, b), kind, size))
    gap = 2
    PADX, PADY = 30, 26
    widths = [r[4][2] - r[4][0] + (int(r[6] * 0.95) if card and r[5] in ("big", "gold") else 0) for r in rows]
    heights = [r[4][3] - r[4][1] for r in rows]
    W_ = max(widths) + 2 * PADX
    H_ = sum(heights) + gap * (len(rows) - 1) + 2 * PADY
    txt = Image.new("RGBA", (W_, H_), (0, 0, 0, 0))
    sh = Image.new("RGBA", (W_, H_), (0, 0, 0, 0))
    d, ds = ImageDraw.Draw(txt), ImageDraw.Draw(sh)
    y = PADY
    for (text, f, sw, col, (l, t, r, b), kind, size), w_, h_ in zip(rows, widths, heights):
        x = (W_ - w_) / 2
        d.text((x - l, y - t), text, font=f, fill=col + (255,), stroke_width=sw, stroke_fill=(0, 0, 0, 255))
        ds.text((x - l, y - t + 8), text, font=f, fill=(0, 0, 0, 150), stroke_width=sw, stroke_fill=(0, 0, 0, 150))
        if card and kind in ("big", "gold"):
            ch = int(size * 1.0)
            cw = int(ch * 0.7)
            c = Image.new("RGBA", (cw + 16, ch + 16), (0, 0, 0, 0))
            ImageDraw.Draw(c).rounded_rectangle([8, 8, cw + 7, ch + 7], 10, fill=(B.YELLOW if card == "yellow" else (230, 40, 40)) + (255,),
                                                outline=(0, 0, 0, 255), width=6)
            c = c.rotate(-14, resample=Image.BICUBIC, expand=True)
            cx = min(int(x + (r - l) + size * 0.12), W_ - c.size[0])
            cy = max(int(y + (h_ - c.size[1]) / 2), 0)
            shadow = Image.new("RGBA", c.size, (0, 0, 0, 0))
            shadow.putalpha(c.getchannel("A").point(lambda v: v * 150 // 255))
            sh.alpha_composite(shadow, (cx, min(cy + 8, H_ - c.size[1])))
            txt.alpha_composite(c, (cx, cy))
        y += h_ + gap
    sh = sh.filter(ImageFilter.GaussianBlur(6))
    out = Image.alpha_composite(sh, txt)
    out.save(path)
    return out


def menu_layout(g):
    """Fixed slots for a menu's header and all its items (so nothing moves as they pop in): the largest font at
    which the items flow into <= 3 balanced rows inside max_w and the block fits MENU_MAXH."""
    from PIL import Image, ImageDraw
    probe = ImageDraw.Draw(Image.new("RGBA", (8, 8)))
    hdr = "" if FULL else g.get("header", "")      # full-screen: no header (the title already says what's picked)
    MAXW, MAXH, PADX, PADY = int(g.get("max_w", 1000)), int(g.get("max_h", 170 if FULL else MENU_MAXH)), 30, 22
    hs = 60
    hb = probe.textbbox((0, 0), hdr, font=B.gfont(hs), stroke_width=max(int(hs * 0.09), 5)) if hdr else (0, 0, 0, 0)
    hh = hb[3] - hb[1]
    hgap = (lambda size: int(size * 0.3)) if hdr else (lambda size: 0)
    n = len(g["items"])
    for size in range(76, 38, -2):
        f, sw = B.gfont(size), max(int(size * 0.09), 5)
        sp, gap = int(size * 0.22), int(size * 0.6)
        parts = []
        for it in g["items"]:
            bp = probe.textbbox((0, 0), it["price"], font=f, stroke_width=sw)
            bn = probe.textbbox((0, 0), it["name"], font=f, stroke_width=sw)
            parts.append((bp[2] - bp[0], bn[2] - bn[0]))
        ws = [a + sp + b for a, b in parts]
        best = None
        for nr in (1, 2, 3):
            for cuts in itertools.combinations(range(1, n), nr - 1):
                bd = [0, *cuts, n]
                rows = [list(range(bd[i], bd[i + 1])) for i in range(nr)]
                rw = [sum(ws[k] for k in r) + gap * (len(r) - 1) for r in rows]
                if max(rw) <= MAXW and (best is None or max(rw) < best[0]):
                    best = (max(rw), rows, rw)
            if best:
                break
        if not best:
            continue
        lh = int(size * 1.1)
        H = 2 * PADY + hh + hgap(size) + lh * len(best[1])
        if H <= MAXH or size <= 40:
            break
    W = max(best[0], hb[2] - hb[0]) + 2 * PADX + 40       # +40: room for the lit-up item's 10 % bump
    slots = {}
    for i, (r, w_) in enumerate(zip(best[1], best[2])):
        x = (W - w_) / 2
        cy = PADY + hh + hgap(size) + lh * i + lh / 2
        for k in r:
            slots[k] = (x + ws[k] / 2, cy)
            x += ws[k] + gap
    return {"W": int(W), "H": int(H), "size": size, "hs": hs, "hy": PADY + hh / 2, "slots": slots, "sp": sp, "hdr": hdr}


def make_menu(path, g, L, vis, focus=None, pop=None, hscale=1.0):
    """One state of a menu: header + the first `vis` items; `focus` lights one up (yellow, +10 %) and dims the
    rest; pop=(item, scale) scales one item for the pop-in. Same canvas for every state of the menu."""
    from PIL import Image, ImageDraw, ImageFilter
    W, H = L["W"], L["H"]
    out = Image.new("RGBA", (W, H), (0, 0, 0, 0))

    def put(parts, size, cx, cy, alpha):
        size = max(int(size), 8)
        f, sw = B.gfont(size), max(int(size * 0.09), 4)
        lay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        shd = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        d, ds = ImageDraw.Draw(lay), ImageDraw.Draw(shd)
        sp = int(L["sp"] * size / L["size"]) if L["size"] else 0
        boxes = [d.textbbox((0, 0), t, font=f, stroke_width=sw) for t, _ in parts]
        tw = sum(b[2] - b[0] for b in boxes) + sp * (len(parts) - 1)
        asc = f.getbbox("H")
        x = cx - tw / 2
        for (t, col), b in zip(parts, boxes):
            y = cy - (asc[1] + asc[3]) / 2
            d.text((x - b[0], y), t, font=f, fill=col + (255,), stroke_width=sw, stroke_fill=(0, 0, 0, 255))
            ds.text((x - b[0], y + max(size // 18, 3)), t, font=f, fill=(0, 0, 0, 150), stroke_width=sw, stroke_fill=(0, 0, 0, 150))
            x += b[2] - b[0] + sp
        shd = shd.filter(ImageFilter.GaussianBlur(5))
        lay = Image.alpha_composite(shd, lay)
        if alpha < 1:
            lay.putalpha(lay.getchannel("A").point(lambda v: int(v * alpha)))
        out.alpha_composite(lay)

    if L.get("hdr"):
        put([(L["hdr"], B.YELLOW)], L["hs"] * hscale, W / 2, L["hy"], 1.0)
    for k in range(vis):
        it = g["items"][k]
        sc, pc, col = 1.0, B.YELLOW, (255, 255, 255)
        if focus is not None:
            if k == focus:
                sc, col = 1.1, B.YELLOW
            else:      # dimmed = grey text, outline kept (transparency goes muddy over a busy full-screen frame)
                pc, col = (150, 128, 40), (150, 150, 150)
        if pop and pop[0] == k:
            sc *= pop[1]
        put([(it["price"], pc), (it["name"], col)], L["size"] * sc, *L["slots"][k], 1.0)
    out.save(path)
    return out


TIER_COLORS = {"S": (255, 94, 94), "A": (255, 160, 70), "B": (255, 214, 10), "C": (120, 220, 110), "D": (80, 170, 255), "F": (190, 120, 255)}


def make_tier_board(path, g):
    """Blind-ranking tier list for a 1080-wide Short: S..F rows with the items placed so far, and the item
    being ranked now. Fixed size across states. g: {"title", "tiers": {"S": ["Cat"], ...}, "now": "Snake"|None}"""
    from PIL import Image, ImageDraw
    W_, PAD, PILL, RH, NOW = 1000, 18, 58, 60, 66
    tiers = list(TIER_COLORS)
    H_ = PAD + PILL + 14 + len(tiers) * RH + 10 + NOW + PAD
    im = Image.new("RGBA", (W_, H_), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([0, 0, W_ - 1, H_ - 1], 26, fill=(20, 21, 26, 245))
    fk = B.gfont(32)
    kick = g.get("title", "BLIND RANKING")
    kw = B.spaced_len(d, kick, fk, 5)
    d.rounded_rectangle([(W_ - kw) / 2 - 26, PAD, (W_ + kw) / 2 + 26, PAD + PILL], PILL // 2, fill=B.YELLOW + (255,))
    B.spaced(d, ((W_ - kw) / 2, PAD + 9), kick, fk, B.INK + (255,), 5)
    ft, fi = B.gfont(40), B.gfont(34)
    y = PAD + PILL + 14
    for t in tiers:
        d.rounded_rectangle([18, y + 3, W_ - 18, y + RH - 3], 12, fill=(36, 38, 48, 255))
        d.rounded_rectangle([18, y + 3, 96, y + RH - 3], 12, fill=TIER_COLORS[t] + (255,))
        tw, th, l, tt = B._text_box(d, ft, t)
        d.text((57 - tw / 2 - l, y + (RH - th) / 2 - tt), t, font=ft, fill=B.INK + (255,))
        x = 112
        for it in g.get("tiers", {}).get(t, []):
            tw, th, l, tt = B._text_box(d, fi, it)
            new = it == g.get("just")
            d.rounded_rectangle([x, y + 9, x + tw + 36, y + RH - 9], 10, fill=(B.YELLOW if new else (245, 246, 250)) + (255,))
            d.text((x + 18 - l, y + (RH - th) / 2 - tt), it, font=fi, fill=B.INK + (255,))
            x += tw + 50
        y += RH
    if g.get("now"):
        y += 10
        lab = "UP NOW"
        tw, th, l, tt = B._text_box(d, ft, lab)
        d.text((40 - l, y + (NOW - th) / 2 - tt), lab, font=ft, fill=(225, 232, 255, 255))
        x0 = 40 + tw + 24
        tw2, th2, l2, t2 = B._text_box(d, ft, g["now"])
        d.rounded_rectangle([x0, y + 4, x0 + tw2 + 44, y + NOW - 4], (NOW - 8) // 2, fill=B.YELLOW + (255,))
        d.text((x0 + 22 - l2, y + (NOW - th2) / 2 - t2), g["now"], font=ft, fill=B.INK + (255,))
    im.save(path)
    return im.size


def no_cap_overlap(ass):
    """End each caption when the next begins: overlapping events stack, pushing a line down onto the graphic."""
    def sec(t):
        h, m, x = t.split(":"); return int(h) * 3600 + int(m) * 60 + float(x)
    ls = ass.split("\n")
    idx = [i for i, l in enumerate(ls) if l.startswith("Dialogue: 0,") and ",Cap," in l]
    for i, j in zip(idx, idx[1:]):
        p, q = ls[i].split(",", 3), ls[j].split(",", 3)
        if sec(p[2]) > sec(q[1]) and sec(q[1]) > sec(p[1]):
            p[2] = q[1]; ls[i] = ",".join(p)
    return "\n".join(ls)

def split_caps_at_cuts(ass, ps):
    """Full-screen: a caption that runs over a cut is split at the cut, so each part sits in its own shot's spot (a
    line started above Ahsan's head would otherwise land on Omar's face after the cut)."""
    if not FULL:
        return ass
    def sec(t):
        h, m, x = t.split(":"); return int(h) * 3600 + int(m) * 60 + float(x)
    cuts = [p["out"] for p in ps]
    out = []
    for l in ass.split("\n"):
        if not (l.startswith("Dialogue: 0,") and ",Cap," in l):
            out.append(l)
            continue
        f = l.split(",", 9)
        a, b = sec(f[1]), sec(f[2])
        body = re.sub(r"^\{\\an8\\pos\([^)]*\)\}", "", f[9])
        bounds = [a] + [c for c in cuts if a + 0.001 < c < b - 0.001] + [b]
        segs = [(s0, s1) for s0, s1 in zip(bounds, bounds[1:]) if s1 - s0 >= 0.07] or [(a, b)]
        for s0, s1 in segs:          # a sliver under 0.07 s past a cut is dropped, not shown on the next face
            g = list(f)
            g[1], g[2], g[9] = ass_time(s0), ass_time(s1), cap_pos(ps, s0 + 0.01) + body
            out.append(",".join(g))
    return "\n".join(out)


def ass_time(t):
    t = max(t, 0)
    return f"{int(t // 3600)}:{int(t % 3600 // 60):02d}:{t % 60:05.2f}"


def retimed_words():
    """Whisper word times drift +-0.7 s. Group words into speaker turns, then spread each turn's words
    over the span where that speaker's mic actually has voice."""
    if hasattr(retimed_words, "cache"):
        return retimed_words.cache
    V = busy_map.voiced
    turns, last = [], {}
    for w in B.WORDS:                      # turns are built per speaker, so others' words can't split them
        sp = w["speaker"].rstrip("*").lower()
        if sp == "omar" and w["start"] < B.OMAR_JOINED:
            continue
        u = last.get(sp)
        if u is not None and w["start"] - u["w"][-1]["end"] < 0.6:
            u["w"].append(w)
        else:
            u = {"sp": sp, "w": [w]}
            turns.append(u)
            last[sp] = u
    out = []
    for tid, u in enumerate(turns):
        a, b = u["w"][0]["start"], u["w"][-1]["end"]
        i0, i1 = max(int((a - 0.8) / B.STEP), 0), min(int((b + 0.8) / B.STEP), B.NSTEP - 1)
        on = np.flatnonzero(V[u["sp"]][i0:i1 + 1])
        if len(on):
            ra, rb = (i0 + on[0]) * B.STEP, (i0 + on[-1] + 1) * B.STEP
        else:
            ra, rb = a, b
        lens = np.array([max(len(w["text"].strip()), 2) for w in u["w"]], float)
        starts = ra + (rb - ra) * np.concatenate([[0], np.cumsum(lens)[:-1]]) / lens.sum()
        for w, s in zip(u["w"], starts):
            out.append({"start": float(s), "orig": w["start"], "text": w["text"].strip(), "sp": u["sp"], "tid": tid,
                        "wid": len(out)})
    retimed_words.cache = out
    return out


def captions(pieces, total, title, context=None):
    fixes = CFG["caption_fixes"]
    mutes = B.EDL.get("mute", [])
    # blocks = runs of pieces with continuous audio (one source range, split only by camera switches)
    blocks = []
    for p in pieces:
        a, e = p["ep"], p["ep"] + p["frames"] / FPS
        if blocks and abs(a - blocks[-1]["ep_b"]) < 0.05:
            blocks[-1]["ep_b"] = e
            blocks[-1]["out_b"] = p["out"] + p["frames"] / FPS
            blocks[-1]["pieces"].append(p)
        else:
            blocks.append({"ep_a": a, "ep_b": e, "out_a": p["out"], "out_b": p["out"] + p["frames"] / FPS,
                           "exact": p.get("exact", False), "pieces": [p]})

    def muted(sp, t_):
        return any(m["who"] == sp and m["from"] <= t_ <= m["to"] for m in mutes)

    def clean(w):
        txt = w["text"]
        core = txt.strip(",.?!")
        if core.lower() in ("um", "uh", "hmm", "mm", "umm"):
            return None
        if txt in fixes:
            return fixes[txt]
        if core in fixes:
            return txt.replace(core, fixes[core])
        return txt

    words, used = [], set()
    RW = retimed_words()
    # 1) hand-built clips (answers / questions): exactly the words said inside the clip, in spoken order
    for bi, bl in enumerate(blocks):
        if not bl["exact"]:
            continue
        V = busy_map.voiced

        def voiced_in(sp, t0, t1):
            return V[sp][max(int(t0 / B.STEP), 0):int(t1 / B.STEP) + 1].any()

        def edge_ok(w):
            if w["orig"] < bl["ep_a"] - 0.15:   # well before the clip: speaker must be heard at its start
                return voiced_in(w["sp"], bl["ep_a"], bl["ep_a"] + 0.6)
            if w["orig"] >= bl["ep_b"]:     # just after: speaker must be heard at its end
                return voiced_in(w["sp"], bl["ep_b"] - 0.4, bl["ep_b"])
            return True
        cand = sorted((w for w in RW if bl["ep_a"] - 0.7 <= w["orig"] < bl["ep_b"] + 0.25 and edge_ok(w)
                       and not muted(w["sp"], min(max(w["orig"], bl["ep_a"] + 0.01), bl["ep_b"] - 0.01))),
                      key=lambda w: w["orig"])
        kept = []
        for w in cand:
            used.add(w["wid"])
            txt = clean(w)
            if txt:
                kept.append((w, txt))
        n = len(kept)
        span = max(bl["out_b"] - bl["out_a"] - 0.2, 0.1)
        for i, (w, txt) in enumerate(kept):
            if bl["out_b"] - bl["out_a"] <= 3.5:   # short exact clip: spread its words evenly across it
                t_ = bl["out_a"] + 0.05 + span * i / max(n, 1)
            else:                                  # longer clip: real (voice-aligned) timing, kept inside
                t_ = min(max(bl["out_a"] + w["start"] - bl["ep_a"], bl["out_a"] + 0.02), bl["out_b"] - 0.1)
            words.append((t_, txt, w["sp"], w["tid"], bi))
    # 2) everything else: words placed where the speaker's voice actually is
    for bi, bl in enumerate(blocks):
        if bl["exact"]:
            continue
        for w in RW:
            ws = w["start"]
            if w["wid"] in used or not (bl["ep_a"] <= ws < bl["ep_b"]) or muted(w["sp"], ws):
                continue
            txt = clean(w)
            if not txt:
                continue
            p = next((p for p in bl["pieces"] if p["ep"] <= ws < p["ep"] + p["frames"] / FPS), None)
            if p is None:   # fell in a tightened gap: snap to the next piece
                p = next((p for p in bl["pieces"] if p["ep"] > ws), bl["pieces"][-1])
                ws = p["ep"]
            used.add(w["wid"])
            words.append((p["out"] + ws - p["ep"], txt, w["sp"], w["tid"], bi))
    words.sort()
    # group by speaker turn (and by piece, so a turn split by a cut stays on its own side),
    # so crosstalk never interleaves two people's words
    by = {}
    for t_, txt, sp, tid, pid in words:
        by.setdefault((tid, pid), {"sp": sp, "w": []})["w"].append((t_, txt))
    utts = sorted(by.values(), key=lambda u: u["w"][0][0])
    for u in utts:
        u["a"], u["b"] = u["w"][0][0], u["w"][-1][0] + 0.3
    # drop quick interjections (<=2 words) sitting fully inside someone else's longer sentence
    keep = []
    for u in utts:
        if len(u["w"]) <= 2 and any(v is not u and v["sp"] != u["sp"] and len(v["w"]) >= 4
                                    and v["a"] <= u["a"] and u["b"] <= v["b"] for v in utts):
            continue
        keep.append(u)
    chunks = []
    for u in keep:
        ws_ = []
        for t_, txt in u["w"]:            # re-join Whisper's split numbers: "$2" + ",000"
            if ws_ and txt[:1] in ",." and txt[1:2].isdigit() and ws_[-1][1][-1:].isdigit():
                ws_[-1] = (ws_[-1][0], ws_[-1][1] + txt)
            else:
                ws_.append((t_, txt))
        cur = []
        for t_, txt in ws_:
            if cur and (len(cur) >= 3 or t_ - cur[-1][0] > 0.6 or len(" ".join(x for _, x in cur + [(t_, txt)])) > 20):
                chunks.append(cur)
                cur = []
            cur.append((t_, txt))
        if cur:
            chunks.append(cur)
    chunks.sort(key=lambda c: c[0][0])
    ev = []
    for i, c in enumerate(chunks):
        st = c[0][0]
        en = chunks[i + 1][0][0] if i + 1 < len(chunks) else min(total, c[-1][0] + 1.0)
        en = max(min(en, c[-1][0] + 1.4), st + 0.45)   # every caption readable for at least ~0.45 s
        text = " ".join(x.rstrip(",.") for _, x in c).upper()
        ev.append(f"Dialogue: 0,{ass_time(st)},{ass_time(en)},Cap,,0,0,0,,{text}")
    head = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {VW}
PlayResY: {VH}
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,SF Compact Rounded,72,&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,900,0,0,0,100,100,0,0,1,6,2,8,60,60,{CAP_V},1
Style: Title,SF Compact Rounded,52,&H000F0F0F,&H000F0F0F,&H000AD6FF,&H00000000,900,0,0,0,100,100,0,0,3,22,0,8,50,50,{TITLE_V},1
Style: Ctx,SF Compact Rounded,48,&H00FFFFFF,&H00FFFFFF,&H12120F0F,&H00000000,900,0,0,0,100,100,0,0,3,18,0,8,150,150,440,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 1,{ass_time(0)},{ass_time(total)},Title,,0,0,0,,{title}
"""
    if context:   # one-line context card under the title for the first few seconds
        head += f"Dialogue: 1,{ass_time(0)},{ass_time(context['seconds'])},Ctx,,0,0,0,,{context['text']}\n"
    return head + "\n".join(ev) + "\n"



def cap_pos(pieces, t):
    """ASS override for one caption: band layout -> none (captions live in the band under the title); full-screen ->
    the spot layout_text() chose for the shot it starts in (off the faces)."""
    if not FULL:
        return ""
    for p in pieces:
        if t < p["out"] + p["frames"] / FPS:
            return f"{{\\an8\\pos({VW // 2},{int(p['cap_y'])})}}" if p.get("cap_y") is not None else ""
    return ""


def _iv_sub(free, occ):
    """Intervals in `free` minus the `occ` intervals."""
    out = list(free)
    for c, d in occ:
        nxt = []
        for a, b in out:
            if d <= a or c >= b:
                nxt.append((a, b))
                continue
            if c > a:
                nxt.append((a, c))
            if d < b:
                nxt.append((d, b))
        out = nxt
    return sorted(out)


def _free(occ, h, bot=SAFE_BOT):
    """Gaps at least h px tall in the safe area, between occupied intervals (each padded by GAP)."""
    return [(a, b) for a, b in _iv_sub([(SAFE_TOP, bot)], [(a - GAP, b + GAP) for a, b in occ]) if b - a >= h]


def face_zones(p):
    """Where the faces are in a full-screen piece, as vertical intervals in output pixels: (face boxes, heads), a
    head being the face box plus hair/beanie above (30 % of its height) and beard below (15 %). Robust extents over
    the piece from the Apple Vision tracks (10th/90th percentile); a piece where the face isn't found uses the
    person's usual spot."""
    lay, ppl, VHV = p["layout"], p["people"], p.get("vhv", VH)
    if lay == "lips" or (lay == "board" and len(ppl) == 3):
        return [(0, VHV)], [(0, VHV)]
    if lay == "wide":
        f, _, _ = B.source_for(ppl[0], p["ep"], p["offs"])
        fh = min(VW / (p["cx"]["_wide"][1] * arcy(f, ppl[0])[0]), VHV)
        top = (VHV - fh) / 2
        return [(top, top + fh)], [(top, top + fh)]
    if lay == "solo" or len(ppl) == 1:
        tiles = [(ppl[0], 0, VHV)]
    else:
        th = VHV // len(ppl)
        tiles = [(q, n * th, th - (4 if n < len(ppl) - 1 else 0)) for n, q in enumerate(ppl)]
    F, H, dur = [], [], p["frames"] / FPS
    for who, ty, th in tiles:
        f, t, kind = B.source_for(who, p["ep"], p["offs"])
        ar, cy = arcy(f, who)
        sw, sh, x0, y0 = B.cover(VW, th, ar, p["cx"].get(who, 0.5), cy)
        tr = face_track(f)
        tops, bots, hs = [], [], []
        if tr:
            fps, n = tr["fps"], len(tr["cy"])
            for k in range(max(int(t * fps), 0), min(int((t + dur) * fps) + 1, n)):
                c, h = tr["cy"][k], tr["fh"][k]
                if c is not None and h:
                    tops.append((c - h / 2) * sh - y0 + ty)
                    bots.append((c + h / 2) * sh - y0 + ty)
                    hs.append(h * sh)
            if len(tops) < 3:
                cs, hh = [c for c in tr["cy"] if c is not None], [h for h in tr["fh"] if h]
                if cs and hh:
                    c, h = float(np.median(cs)), float(np.median(hh))
                    tops, bots, hs = [(c - h / 2) * sh - y0 + ty], [(c + h / 2) * sh - y0 + ty], [h * sh]
        if not tops:
            F.append((ty, ty + th))
            H.append((ty, ty + th))
            continue
        ft, fb, fh = float(np.percentile(tops, 10)), float(np.percentile(bots, 90)), float(np.median(hs))
        F.append((max(ft, ty), min(fb, ty + th)))
        H.append((max(ft - 0.30 * fh, ty), min(fb + 0.15 * fh, ty + th)))
    return F, H


def place_graphic(h, F, H, res):
    """(top edge, scale) for a callout/menu in a full-screen shot: right under the title, clear of every head (hair
    and beard included), else clear of the face boxes only, shrinking down to 55 % if that's what it takes. Labels
    never go below a face (that's the captions' spot). No room -> None: the label sits this shot out rather than
    cover a face."""
    top_face = min(a for a, _ in F)
    for sc in (1.0, 0.85, 0.75, 0.65, 0.55):
        for occ in (H, F):
            g = _free(occ + res, h * sc)
            if g and g[0][0] < top_face:
                return g[0][0], sc
    # a close-up that fills the frame: over the hair / forehead, never down to the eyes (eyes ~35 % into the box)
    fore = [(a + 0.2 * (b - a), b) for a, b in F]
    for sc in (1.0, 0.85, 0.75, 0.65, 0.55):
        g = _free(fore + res, h * sc)
        if g and g[0][0] < min(a for a, _ in fore):
            return g[0][0], sc
    return None


def place_caption(F, H, res):
    """Top edge for the captions in a full-screen shot: just under a head (over the chest) if there's room, else
    just above one (over the background), else any gap clear of the heads / face boxes; a close-up that fills the
    frame gets them a little lower (down to CAP_LOW), and failing everything they sit at the lowest allowed spot
    (over the chin at worst, never the eyes)."""
    for bot in (SAFE_BOT, CAP_LOW):
        for occ in (H, F):
            gaps = _free(occ + res, CAP_H, bot)
            if not gaps:
                continue
            under = [a for a, b in gaps if any(abs(a - (o[1] + GAP)) < 1 for o in occ)]
            over = [b - CAP_H for a, b in gaps if any(abs(b - (o[0] - GAP)) < 1 for o in occ)]
            if under:
                return under[-1]
            if over:
                return over[0]
            return gaps[0][0]
    return CAP_LOW - CAP_H


def layout_text(sh, ps, total, base):
    """Where one Short's text goes. Trims lingering labels (CALLOUT_MAX). Band layout: the fixed spots in the band.
    Full-screen: shot by shot, off the faces - callouts/menus as high as they fit without touching a head (at
    least not a face), captions hugging a head (under the chin if there's room, else above the hair), and a game
    board at the top in place of the title, scaled so it ends above every face it shares the screen with."""
    gfx = sh.get("graphics", [])
    win = {}
    cos = [gi for gi, g in enumerate(gfx) if g.get("type") == "callout"]
    last_co = max(cos, key=lambda gi: gfx[gi]["from"]) if cos else None
    for gi in cos:
        a_, b_ = ep_to_out(ps, gfx[gi]["from"]), ep_to_out(ps, gfx[gi]["to"])
        win[gi] = (a_, b_ if gi == last_co else min(b_, a_ + CALLOUT_MAX))
    for gi, g in enumerate(gfx):
        if g.get("type") == "menu":
            win[gi] = (ep_to_out(ps, g["from"]), ep_to_out(ps, g["to"]))
    res = {"win": win, "title_end": total, "board": None}
    if not FULL:
        res["spans"] = lambda gi, s0, s1, h, y: [(s0, s1, y, 1.0)] if s1 > s0 else []
        return res
    ends = [p["out"] + p["frames"] / FPS for p in ps]
    zones = [face_zones(p) for p in ps]
    show_title = sh.get("show_title") is not False
    boards = [g for g in gfx if g.get("type") in ("fm_board", "tier_board")]
    bz = None
    if boards:
        a_b, b_b = min(ep_to_out(ps, g["from"]) for g in boards), max(ep_to_out(ps, g["to"]) for g in boards)
        mk = {"fm_board": make_fm_board, "tier_board": make_tier_board}
        gh = max(mk[g["type"]](f"{base}_probe.png", g)[1] for g in (boards[0], boards[-1]))
        ftop = min([min(a for a, _ in zones[i][0]) for i, p in enumerate(ps) if ends[i] > a_b and p["out"] < b_b] + [VH])
        bs = min(max((ftop - GAP - TITLE_BOX[0]) / gh, 0.8), 1.0)
        res["board"], res["title_end"] = (TITLE_BOX[0], bs), a_b
        bz = (a_b, b_b, (TITLE_BOX[0], TITLE_BOX[0] + gh * bs))

    def base_res(i):
        r = [TITLE_BOX] if show_title and ps[i]["out"] < res["title_end"] - 0.05 else []
        if bz and ends[i] > bz[0] and ps[i]["out"] < bz[1]:
            r.append(bz[2])
        return r
    for i, p in enumerate(ps):      # captions first: they carry the words, labels fit around them
        p["cap_y"] = place_caption(*zones[i], base_res(i))
    place, used = {}, {i: [] for i in range(len(ps))}
    for gi, g in enumerate(gfx):
        if gi not in win:
            continue
        a, b = win[gi]
        h = make_callout(f"{base}_probe.png", g).height if g["type"] == "callout" else menu_layout(g)["H"]
        for i, p in enumerate(ps):
            if ends[i] <= a or p["out"] >= b:
                continue
            busy = [(y0, y1) for y0, y1, t0, t1 in used[i] if t0 < b and t1 > a]
            got = place_graphic(h, *zones[i], base_res(i) + busy + [(p["cap_y"], p["cap_y"] + CAP_H)])
            place[(gi, i)] = None if got is None else (got[0], got[1], h)
            if got:
                used[i].append((got[0], got[0] + h * got[1], a, b))
    res["zones"], res["place"] = zones, {k: v for k, v in place.items() if v}

    def spans(gi, s0, s1, h, y):
        out = []
        for i, p in enumerate(ps):
            c0, c1 = max(s0, p["out"]), min(s1, ends[i])
            if c1 - c0 > 1e-4 and place.get((gi, i)):          # None: this shot has no room off the faces
                yt, fit, h0 = place[(gi, i)]
                out.append((c0, c1, yt + h0 * fit / 2, fit))
        return out
    res["spans"] = spans
    return res



def captions_from_audio(wav, total, title, context=None, pieces=(), extra_fixes=None):
    """Captions transcribed from the finished short's own audio: timing is exact by construction."""
    js = wav + ".words.json"
    env = dict(os.environ, PATH=os.path.join(PROJ, "tools/bin") + ":" + os.environ.get("PATH", ""),
               HF_HOME=os.path.join(PROJ, "tools/hf"))
    subprocess.run([os.path.join(PROJ, "tools/whisper-env/bin/python"), os.path.join(HERE, "transcribe_words.py"),
                    wav, js], check=True, env=env, capture_output=True)
    fixes = CFG["caption_fixes"]
    words = []
    for w in json.load(open(js)):
        txt = w["text"]
        core = txt.strip(",.?!")
        if core.lower() in ("um", "uh", "hmm", "mm", "umm"):
            continue
        if txt in fixes:
            txt = fixes[txt]
        elif core in fixes:
            txt = txt.replace(core, fixes[core])
        if words and txt[:1] == "-" and len(txt) > 1:        # Whisper splits "Jack -o -lantern"
            m = words[-1][1] + txt
            words[-1] = (words[-1][0], fixes.get(m, fixes.get(m.rstrip(",.?!"), m.rstrip(",.?!")) + m[len(m.rstrip(",.?!")):]), w["end"])
        elif words and txt[:1] in ",." and txt[1:2].isdigit() and words[-1][1][-1:].isdigit():
            words[-1] = (words[-1][0], words[-1][1] + txt, w["end"])
        else:
            words.append((w["start"], txt, w["end"]))
    # multi-word fixes ("start with 39" -> "start with Thermostat"), matched on bare lowercase words
    # global fixes, then this Short's own ("caption_phrase_fixes" in its entry: a fix only right in that Short)
    for src, dst in {**CFG.get("caption_phrase_fixes", {}), **(extra_fixes or {})}.items():
        sw, dw = src.lower().split(), dst.split()
        i = 0
        while i + len(sw) <= len(words):
            if [x[1].strip(",.?!").lower() for x in words[i:i + len(sw)]] != sw:
                i += 1
                continue
            old = words[i:i + len(sw)]
            tails = [x[1][len(x[1].rstrip(",.?!")):] for x in old]
            st, en = old[0][0], old[-1][2]
            if len(dw) == len(sw):          # word for word: each keeps its own timing
                words[i:i + len(sw)] = [(o[0], d + tl, o[2]) for o, d, tl in zip(old, dw, tails)]
                i += len(dw)
                continue
            step = (en - st) / len(dw)
            words[i:i + len(sw)] = [(st + k * step, dw[k] + (tails[k] if len(dw) == len(sw) else
                                                             (tails[-1] if k == len(dw) - 1 else "")),
                                     st + (k + 1) * step) for k in range(len(dw))]
            i += len(dw)
    chunks, cur = [], []
    for t_, txt, e_ in words:
        if cur and (len(cur) >= 3 or t_ - cur[-1][2] > 0.5 or len(" ".join(x for _, x, _ in cur + [(t_, txt, e_)])) > 20
                    or cur[-1][1][-1:] in ".?!"):
            chunks.append(cur)
            cur = []
        cur.append((t_, txt, e_))
    if cur:
        chunks.append(cur)
    ev = []
    for i, c in enumerate(chunks):
        st, en = c[0][0], c[-1][2] + 0.25
        if i + 1 < len(chunks):
            en = min(en, chunks[i + 1][0][0])
        en = max(min(en, total), st + 0.4)
        ev.append(f"Dialogue: 0,{ass_time(st)},{ass_time(en)},Cap,,0,0,0,," + cap_pos(pieces, st + 0.05)
                  + " ".join(x.rstrip(",.") for _, x, _ in c).upper())
    head = captions([], total, title, context)    # styles + title/context lines only
    return head + "\n".join(ev) + "\n"

def main():
    os.makedirs(OUTDIR, exist_ok=True)
    os.makedirs(VP, exist_ok=True)
    if B.OMAR_LEGACY:
        B.OMAR_TILE = tuple(json.load(open(os.path.join(SCR, "omar_tile.json"))))
    want = set(sys.argv[1:])
    act = B.build_activity()
    markers = json.load(open(os.path.join(PROJ, B.MARKERS)))
    game_marks = sorted({round(m["t"] / 1000, 1) for m in markers if m["type"] == "game"})
    base_mutes = list(B.EDL.get("mute", []))
    for sh in CFG["shorts"]:
        B.EDL["mute"] = base_mutes + [m for s2 in CFG["shorts"] for m in s2.get("mute", [])]
    B.EDL["gain_ranges"] = list(B.EDL.get("gain_ranges", [])) + [g for s2 in CFG["shorts"] if not want or s2["id"] in want
                                                                   for g in s2.get("gain", [])]
    # a Short can lift an episode mute for itself ("unmute": the episode muted Ahsan to let Omar through, etc.)
    for um in [u for s2 in CFG["shorts"] if not want or s2["id"] in want for u in s2.get("unmute", [])]:
        kept = []
        for m in B.EDL["mute"]:
            if m["who"] != um["who"] or m["to"] <= um["from"] or m["from"] >= um["to"]:
                kept.append(m)
                continue
            if m["from"] < um["from"]:
                kept.append(dict(m, to=um["from"]))
            if m["to"] > um["to"]:
                kept.append(dict(m, **{"from": um["to"]}))
        B.EDL["mute"] = kept
    busy = busy_map(act)               # after the mutes above, so a muted voice doesn't hold a pause open
    # same rules as the episode: keep whoever's saying something when two talk at once, show laughs
    print("  overlaps resolved:", len(B.overlap_winners(act)), flush=True)
    a16 = os.path.join(SCR, "a16")
    for p, f in B.TRACK.items():
        e = B.wav_energy_db(os.path.join(a16, f + ".wav"), B.MIC_OFF.get(p, 0.0)) + B.CFG.get("mic_level_db", {}).get(p, 0.0)
        near = np.convolve(act[p].astype(int), np.ones(7, int), "same") > 0
        B.REACT[p] = (e > B.EDL.get("reactions", {}).get("db", -40)) & ~near
        B.EDB[p] = e
    plans = []
    for n, sh in enumerate(CFG["shorts"], 1):
        if want and sh["id"] not in want:
            continue
        pieces, total = plan_short(sh, act, busy, game_marks)
        plans.append((n, sh, pieces, total))
        print(f"short {n} '{sh['title']}': {total:.1f}s, {len(pieces)} pieces", flush=True)
    # "mute_offscreen": [who] -> that person is heard only while their own face is on screen
    for _, sh, ps, _ in plans:
        for who in sh.get("mute_offscreen", []):
            for q in ps:
                if who not in q["people"] or len(q["people"]) > 1:
                    B.EDL["mute"].append({"who": who, "from": q["ep"], "to": q["ep"] + q["frames"] / FPS})
    for _, sh, ps, _ in plans:          # "head": taller title band (e.g. room for a game board above the face)
        for q in ps:
            q["vhv"] = VH - (0 if FULL else sh.get("head", HEAD))
    jobs = [p for _, _, ps, _ in plans for p in ps]
    with cf.ThreadPoolExecutor(6) as ex:
        list(ex.map(render_vpiece, jobs))
    # one audio pass for all shorts (loads the mic tracks once), then split per short
    allp, starts, pos = [], [], 0.0
    for _, _, ps, total in plans:
        starts.append(pos)
        for p in ps:
            q = dict(p)
            q["out"] = pos + p["out"]
            allp.append(q)
        pos += total
    mixwav = os.path.join(B.WORK, "shorts_mix_full.wav" if FULL else "shorts_mix.wav")
    B.build_audio(allp, act, B.sfx_windows(), mixwav)
    for (n, sh, ps, total), st in zip(plans, starts):
        base = os.path.join(B.WORK, f"short_{sh['id']}" + ("_full" if FULL else ""))
        with open(base + "_concat.txt", "w") as f:
            f.writelines(f"file '{p['path']}'\n" for p in ps)
        subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i",
                        base + "_concat.txt", "-c", "copy", base + "_v.mp4"], check=True)
        subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{st:.3f}", "-t", f"{total:.3f}", "-i", mixwav,
                        "-af", f"afade=in:st=0:d=0.05,afade=out:st={max(total - 0.4, 0):.3f}:d=0.4", base + "_a.wav"], check=True)
        B.master(base + "_a.wav", base + "_a.m4a", -14, ["-c:a", "aac", "-b:a", "192k"])
        lay = layout_text(sh, ps, total, base)     # where each label/menu/board/caption goes (full-screen: off the faces)
        if os.environ.get("TEXT_LOG"):              # debugging: every shot's face zones and caption spot
            with open(os.environ["TEXT_LOG"], "a") as fh:
                for i, p in enumerate(ps):
                    fh.write(json.dumps({"short": sh["id"], "out": round(p["out"], 2), "who": p["people"], "layout": p["layout"],
                                         "zones": lay.get("zones", [None] * len(ps))[i], "cap_y": p.get("cap_y"),
                                         "gfx": {str(k[0]): v[:2] for k, v in lay.get("place", {}).items() if k[1] == i}}) + "\n")
                fh.write(json.dumps({"short": sh["id"], "win": {str(k): v for k, v in lay["win"].items()},
                                     "ends": [round(p["out"] + p["frames"] / FPS, 3) for p in ps]}) + "\n")
        with open(base + ".ass", "w") as f:
            ass = captions_from_audio(base + "_a.wav", total, sh["title"], sh.get("context"), ps,
                                     sh.get("caption_phrase_fixes"))
            if sh.get("show_title") is False:   # no on-video title (e.g. a game board needs the room); captions move up
                ass = "\n".join(l for l in ass.split("\n") if not l.startswith("Dialogue: 1,") or ",Title," not in l)
                ass = ass.replace(f",1,6,2,8,60,60,{CAP_V},1", f",1,6,2,8,60,60,{sh.get('cap_y', TITLE_V)},1")
            elif lay["title_end"] < total:      # full-screen game board: its own header takes over from the title
                ass = ass.replace(f"Dialogue: 1,{ass_time(0)},{ass_time(total)},Title,",
                                  f"Dialogue: 1,{ass_time(0)},{ass_time(lay['title_end'])},Title,")
            f.write(split_caps_at_cuts(no_cap_overlap(ass), ps))
        out = os.path.join(OUTDIR, f"Short {n} - {sh['title']}.mp4")
        # per-Short graphics (e.g. the imposter stamp when he's caught), timed on the episode clock
        ins, vf, last = [], [f"[0:v]pad={VW}:{VH}:0:{0 if FULL else sh.get('head', HEAD)}:color=0x111214[hd]"], "hd"
        from PIL import Image as _I
        for gi, g in enumerate(sh.get("graphics", [])):
            png = f"{base}_g{gi}.png"
            if g.get("type") == "callout":
                # pops in (small -> overshoot -> settle over ~0.14 s), centred on its spot; half-open windows so
                # back-to-back callouts never share a frame
                im = make_callout(png, g)
                a_, b_ = lay["win"][gi]
                states = [(a_, a_ + 0.07, 0.62), (a_ + 0.07, a_ + 0.14, 1.12), (a_ + 0.14, b_, 1.0)] if g.get("pop", True) \
                    else [(a_, b_, 1.0)]
                si = 0
                for s0, s1, sc in states:
                    for c0, c1, yc, fit in lay["spans"](gi, s0, min(s1, b_), im.height, g.get("y", 700)):
                        p_ = png
                        if abs(sc * fit - 1.0) > 1e-3:
                            p_ = f"{base}_g{gi}_s{si}.png"
                            im.resize((max(int(im.width * sc * fit), 2), max(int(im.height * sc * fit), 2)), _I.LANCZOS).save(p_)
                        ins += ["-i", p_]
                        k = len(ins) // 2 + 1
                        vf.append(f"[{last}][{k}:v]overlay=x=(W-w)/2:y={yc:.0f}-h/2:enable='gte(t,{c0:.3f})*lt(t,{c1:.3f})'[o{gi}s{si}]")
                        last = f"o{gi}s{si}"
                        si += 1
                continue
            if g.get("type") == "menu":
                # each "$price NAME" pops in as it's read, the one being discussed lights up
                L = menu_layout(g)
                ev = sorted([(g["from"], "h", None)] + [(it["at"], "i", k) for k, it in enumerate(g["items"])]
                            + [(t, "f", k) for t, k in g.get("focus", [])], key=lambda e: e[0])
                end_ = ep_to_out(ps, g["to"])
                vis, focus, si = 0, None, 0
                for i, (t, kind, k) in enumerate(ev):
                    s0 = ep_to_out(ps, t)
                    s1 = min(ep_to_out(ps, ev[i + 1][0]) if i + 1 < len(ev) else end_, end_)
                    if kind == "i":
                        vis, focus = max(vis, k + 1), None
                    elif kind == "f":
                        focus = k
                    steps = ([(s0, s0 + 0.07, 0.62), (s0 + 0.07, s0 + 0.14, 1.12), (s0 + 0.14, s1, 1.0)] if kind in ("h", "i")
                             else [(s0, s0 + 0.08, 1.12), (s0 + 0.08, s1, 1.0)])
                    for a0, a1, sc in steps:
                        a1 = min(a1, s1)
                        if a1 <= a0:
                            continue
                        p0 = f"{base}_g{gi}_m{si}.png"
                        im = make_menu(p0, g, L, vis, focus, pop=(k, sc) if kind != "h" and sc != 1.0 else None,
                                       hscale=sc if kind == "h" else 1.0)
                        for c0, c1, yc, fit in lay["spans"](gi, a0, a1, L["H"], g.get("y", 665)):
                            p_ = p0
                            if abs(fit - 1.0) > 1e-3:
                                p_ = f"{base}_g{gi}_m{si}_f{int(round(fit * 100))}.png"
                                im.resize((max(int(im.width * fit), 2), max(int(im.height * fit), 2)), _I.LANCZOS).save(p_)
                            ins += ["-i", p_]
                            kk = len(ins) // 2 + 1
                            vf.append(f"[{last}][{kk}:v]overlay=x=(W-w)/2:y={yc:.0f}-h/2:enable='gte(t,{c0:.3f})*lt(t,{c1:.3f})'[o{gi}m{si}]")
                            last = f"o{gi}m{si}"
                            si += 1
                continue
            if g.get("type") == "tier_board":
                gw, gh = make_tier_board(png, g)
            elif g.get("type") == "fm_board":
                gw, gh = make_fm_board(png, g)
            elif g.get("type") == "board":
                B.make_board(png, g)
                im = _I.open(png)
                tw_ = int(g.get("width", 980))
                im = im.resize((tw_, int(im.size[1] * tw_ / im.size[0])), _I.LANCZOS)
                im.save(png)
                gw, gh = im.size
            elif g.get("style") == "imposter":
                gw, gh = B.make_pill(png, g["text"].upper(), g.get("size", 66), B.RED, (255, 255, 255))
            else:
                gw, gh = B.make_pill(png, g["text"], g.get("size", 66))
            a_ = ep_to_out(ps, g["from"]); b_ = ep_to_out(ps, g["to"])
            if lay["board"] and g.get("type") in ("fm_board", "tier_board"):
                gy, bs = lay["board"]               # full-screen: at the top, scaled to end above the faces
                if bs < 0.999:
                    im = _I.open(png)
                    im.resize((max(int(im.width * bs), 2), max(int(im.height * bs), 2)), _I.LANCZOS).save(png)
            else:
                gy = g.get("y", 300)
            ins += ["-i", png]
            k = len(ins) // 2 + 1
            vf.append(f"[{last}][{k}:v]overlay=x=(W-w)/2:y={gy}:enable='between(t,{a_:.2f},{b_:.2f})'[o{gi}]")
            last = f"o{gi}"
        vf.append(f"[{last}]ass={base}.ass:fontsdir=/Library/Fonts[vout]")
        subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-y", "-i", base + "_v.mp4", "-i", base + "_a.m4a"] + ins +
                       ["-filter_complex", ";".join(vf), "-map", "[vout]", "-map", "1:a",
                        "-c:v", "h264_videotoolbox", "-b:v", "10M", "-c:a", "copy", "-movflags", "+faststart",
                        "-shortest", out], check=True)
        print("DONE", out, flush=True)


if __name__ == "__main__":
    main()
