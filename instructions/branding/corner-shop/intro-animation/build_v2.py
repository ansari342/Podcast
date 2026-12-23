"""Corner Shop red-pen intro v2: no pen. The lines draw themselves, then colour
fills in (awning stripes paint down one by one, window and door wash in), the name
is traced in outline and then filled, an underline swooshes in and the shop hops.
5 s, 1920x1080, 30 fps. Music: "Like That" (Anno Domini Beats), drop on the name.

Usage: python3 build_v2.py <scratch_dir> <ffmpeg>   (ONLY=0,30,60 to spot-check frames)
Writes corner-shop-intro-v2(.mp4|-silent.mp4); with NOFILL=1, the no-fill v3 instead.
"""
import math, os, struct, subprocess, sys, wave
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
SCRATCH, FFMPEG = sys.argv[1], sys.argv[2]
ROOT = os.path.normpath(os.path.join(HERE, "..", "..", "..", ".."))
MUSIC = os.path.join(ROOT, "podcast old", "Like That - Anno Domini Beats.mp3")
MUSIC_START = 30.96          # drop (~33.96 s) lands at 3.0 s
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
FPS, SECONDS, SR = 30, 5, 44100

GROUND = (0.15, 0.55)
LINES = (0.45, 2.3)
WALLS = (1.9, 2.3)
STRIPES = (2.2, 2.9)          # six stripes, staggered
WINDOW = (2.55, 2.9)
DOOR = (2.7, 3.05)
WORD_LINE = (2.95, 3.85)
WORD_FILL = (3.6, 4.05)
SWOOSH = (3.95, 4.3)
BOUNCE = (4.4, 4.9)
RED, CREAM = "#C0392B", "#FBF7EF"

T = dict(ground=GROUND, lines=LINES, walls=WALLS, stripes=STRIPES, window=WINDOW, door=DOOR,
         wordLine=WORD_LINE, wordFill=WORD_FILL, swoosh=SWOOSH, bounce=BOUNCE)
SCRIPT = """
<script>
const T = %s;
const RED = '%s';
const clamp = x => Math.max(0, Math.min(1, x));
const ease = x => x < .5 ? 2*x*x : 1 - Math.pow(-2*x + 2, 2)/2;
const back = x => 1 + 2.2*Math.pow(x - 1, 3) + 1.2*Math.pow(x - 1, 2);   // slight overshoot
const prog = (t, [a, b]) => clamp((t - a) / (b - a));
const NS = 'http://www.w3.org/2000/svg';
const mk = (tag, attrs, parent, before) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  parent.insertBefore(e, before || null); return e;
};

function frame(t) {
  const svg = document.querySelector('svg');
  const shopG = svg.querySelector(':scope > g');
  const texts = [...svg.querySelectorAll('text')];
  const sign = texts[0], word = texts[texts.length - 1];
  const strokes = [...svg.querySelectorAll('path,rect,circle')].filter(e =>
      !e.closest('clipPath') && !e.closest('defs') && getComputedStyle(e).stroke !== 'none');
  const ground = strokes.find(e => e.parentNode === svg);
  const lines = strokes.filter(e => e !== ground);

  // flat line has a zero-height box: give it a filter measured in page units
  const fu = svg.querySelector('#ink').cloneNode(true);
  fu.id = 'inkU'; fu.setAttribute('filterUnits', 'userSpaceOnUse');
  Object.entries({x: 0, y: 0, width: 1200, height: 800}).forEach(([k, v]) => fu.setAttribute(k, v));
  svg.querySelector('defs').appendChild(fu);
  ground.setAttribute('filter', 'url(#inkU)');
  const seed = 7 + Math.floor(t * 30 / 4) %% 3;                     // boiling ink
  svg.querySelectorAll('#ink feTurbulence, #inkU feTurbulence').forEach(f => f.setAttribute('seed', seed));

  const dash = (e, p) => {
    const len = e.getTotalLength();
    e.style.strokeDasharray = `${len} ${len + 2}`;
    e.style.strokeDashoffset = len * (1 - p);
    e.style.visibility = p > 0 ? 'visible' : 'hidden';
    if (e.getAttribute('fill') && e.getAttribute('fill') !== 'none') e.style.fillOpacity = p >= 1 ? 1 : 0;
  };
  dash(ground, ease(prog(t, T.ground)));

  // shop outlines: drawn in sequence, but overlapping so several lines grow at once
  const pl = prog(t, T.lines), n = lines.length, span = 2.2 / (n + 1.2);
  lines.forEach((e, i) => dash(e, ease(clamp((pl - i * (1 - span) / (n - 1)) / span))));

  // sign lettering: trace outline, then fill
  const traceText = (el, pLine, pFill, dashLen) => {
    el.style.stroke = RED; el.style.strokeWidth = el === sign ? 1.2 : 2;
    el.style.strokeDasharray = `${dashLen * pLine + .01} 4000`;   // each glyph contour grows from its start
    el.style.fillOpacity = pFill;
    el.style.visibility = pLine > 0 ? 'visible' : 'hidden';
  };
  const ls = clamp((pl - .12) / .3);
  traceText(sign, ease(ls), clamp((pl - .35) / .15), 160);
  traceText(word, ease(prog(t, T.wordLine)), ease(prog(t, T.wordFill)), 480);

  // ---- fills (behind the outlines) ----
  const [body, fascia] = shopG.querySelectorAll(':scope > rect');
  const pw = prog(t, T.walls);
  for (const r of [body, fascia]) { r.setAttribute('fill', '#FFFFFF'); r.style.opacity = ease(pw); }

  // awning stripes paint downwards, left to right, alternating red / white
  const bars = [...shopG.querySelectorAll('g[clip-path] rect')];
  const ps = prog(t, T.stripes);
  bars.forEach((r, i) => {
    r.setAttribute('fill', i %% 2 ? '#FFFFFF' : RED);
    const p = back(clamp((ps - i * .12) / .4));
    r.style.transformBox = 'fill-box'; r.style.transformOrigin = '50%% 0';
    r.style.transform = `scaleY(${p})`;
    r.style.opacity = p > 0 ? 1 : 0;
  });

  // window glow and door wash bloom in from the centre
  const lastG = [...shopG.querySelectorAll(':scope > g')].pop();
  const bloom = (el, p) => {
    el.style.transformBox = 'fill-box'; el.style.transformOrigin = '50%% 50%%';
    el.style.transform = `scale(${.3 + .7 * back(p)})`; el.style.opacity = p > 0 ? Math.min(1, p * 1.6) : 0;
  };
  const win = mk('rect', {x: -103, y: -132, width: 96, height: 80, rx: 4, fill: '#F6C26B', filter: 'url(#ink)'}, shopG, lastG);
  bloom(win, prog(t, T.window));
  const door = mk('rect', {x: 27, y: -138, width: 76, height: 136, fill: '#F2B8AE', filter: 'url(#ink)'}, shopG, lastG);
  bloom(door, prog(t, T.door));

  // underline swoosh
  const sw = mk('path', {d: 'M 430,660 Q 600,690 790,652', fill: 'none', stroke: RED, 'stroke-width': 5,
                         'stroke-linecap': 'round', filter: 'url(#ink)'}, svg);
  dash(sw, ease(prog(t, T.swoosh)));

  // hop: squash-and-stretch once everything is in
  const pb = prog(t, T.bounce);
  const hop = Math.sin(pb * Math.PI) * 26, sq = pb > 0 && pb < 1 ? .06 * Math.sin(pb * Math.PI * 2) : 0;
  shopG.setAttribute('transform', `translate(600,${470 - hop}) scale(${1.15 * (1 + sq)},${1.15 * (1 - sq)})`);
}
const HP = new URLSearchParams(location.hash.slice(1));
document.fonts.ready.then(() => frame(parseFloat(HP.get('t') || '5')));
</script>""" % ({k: list(v) for k, v in T.items()}, RED)

# NOFILL=1 -> v3: same line animation, but no colour fills (pure red-pen line drawing)
NOFILL = os.environ.get("NOFILL") == "1"
TAG = "v3" if NOFILL else "v2"
if NOFILL:
    SCRIPT = (SCRIPT.replace("// ---- fills (behind the outlines) ----", "if (false) {")
                    .replace("bloom(door, prog(t, T.door));", "bloom(door, prog(t, T.door)); }"))
src = open(os.path.join(HERE, "..", "options", "hand-drawn-v2", "8-red-pen.html")).read()
page = os.path.join(HERE, f"intro-{TAG}.html")
open(page, "w").write(src.replace("</body>", SCRIPT + "</body>"))

frames = os.path.join(SCRATCH, f"cs-{TAG}-frames")
os.makedirs(frames, exist_ok=True)
def render(i):
    out = os.path.join(frames, f"{i:04d}.png")
    subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
                    f"--user-data-dir={SCRATCH}/cs-anim-{i % 6}", "--virtual-time-budget=4000",
                    "--force-device-scale-factor=1.6", "--window-size=1200,800", f"--screenshot={out}",
                    f"file://{page}#t={i / FPS:.4f}"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return os.path.exists(out)
only = os.environ.get("ONLY")
idx = [int(x) for x in only.split(",")] if only else range(FPS * SECONDS)
with ThreadPoolExecutor(6) as ex:
    print("frames:", sum(ex.map(render, idx)))
if only:
    sys.exit()

# sound: soft rising plucks as each stripe paints in, a tap for window and door,
# an airy swish for the underline, and a pop when the shop lands
buf = [0.0] * (SR * SECONDS)
def add(start, dur, fn, gain):
    s = int(start * SR)
    for k in range(int(dur * SR)):
        if s + k < len(buf):
            buf[s + k] += gain * fn(k / SR)
pluck = lambda f: (lambda x: (math.sin(2 * math.pi * f * x) + .3 * math.sin(4 * math.pi * f * x)) * math.exp(-x * 18))
notes = [523.3, 587.3, 659.3, 784.0, 880.0, 1046.5]          # C major pentatonic-ish climb
for i, f in enumerate([] if NOFILL else notes):
    add(STRIPES[0] + i * .12 * (STRIPES[1] - STRIPES[0]) + .03, .35, pluck(f), .22)
if not NOFILL:
    add(WINDOW[0] + .05, .3, pluck(1318.5), .15)
    add(DOOR[0] + .05, .3, pluck(1568.0), .15)
import random; random.seed(2)
lp = 0.0
def swish(x, d=SWOOSH[1] - SWOOSH[0]):
    global lp
    lp += .25 * (random.uniform(-1, 1) - lp)
    return lp * math.sin(math.pi * min(1, x / d))
add(SWOOSH[0], SWOOSH[1] - SWOOSH[0], swish, .5)
add(BOUNCE[1] - .02, .12, lambda x: math.sin(2 * math.pi * (120 - 300 * x) * x) * math.exp(-x * 30), .35)
sfx = os.path.join(SCRATCH, f"cs-{TAG}-sfx.wav")
with wave.open(sfx, "w") as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, v)) * 32000)) for v in buf))

vid = ["-framerate", str(FPS), "-i", os.path.join(frames, "%04d.png")]
venc = ["-vf", "scale=1920:1080:flags=lanczos", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "16", "-preset", "slow"]
out = os.path.join(HERE, f"corner-shop-intro-{TAG}.mp4")
subprocess.run([FFMPEG, "-loglevel", "error", "-y", *vid,
                "-ss", str(MUSIC_START), "-t", str(SECONDS), "-i", MUSIC, "-i", sfx,
                "-filter_complex",
                "[1:a]afade=t=in:st=0:d=0.4,afade=t=out:st=4.3:d=0.7,volume=0.8[m];"
                "[2:a]aformat=channel_layouts=stereo,volume=1.4[s];"
                "[m][s]amix=inputs=2:normalize=0,alimiter=limit=0.95,loudnorm=I=-14:TP=-1.5[a]",
                "-map", "0:v", "-map", "[a]", *venc, "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
                "-t", str(SECONDS), "-movflags", "+faststart", out], check=True)
silent = os.path.join(HERE, f"corner-shop-intro-{TAG}-silent.mp4")
subprocess.run([FFMPEG, "-loglevel", "error", "-y", *vid, *venc, "-movflags", "+faststart", silent], check=True)
print("wrote", out, "and", silent)
