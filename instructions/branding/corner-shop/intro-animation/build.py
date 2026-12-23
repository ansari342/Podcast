"""Corner Shop red-pen intro: a pen draws the shop line by line, writes the name,
then the shop does a little bounce. 5 s, 1920x1080, 30 fps.

Builds intro.html from ../options/hand-drawn-v2/8-red-pen.html (adds the animation
script), renders frames with headless Chrome, synthesizes pen-scratch sounds and
mixes them with "Like That" (Anno Domini Beats) so the beat drops as the name is written.

Usage: python3 build.py <scratch_dir> <ffmpeg>
Writes corner-shop-intro.mp4 (music) and corner-shop-intro-silent.mp4.
"""
import math, os, random, struct, subprocess, sys, wave
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
SCRATCH, FFMPEG = sys.argv[1], sys.argv[2]
ROOT = os.path.normpath(os.path.join(HERE, "..", "..", "..", ".."))       # "Podcast Full"
MUSIC = os.path.join(ROOT, "podcast old", "Like That - Anno Domini Beats.mp3")
MUSIC_START = 30.96          # drop (~33.96 s) lands at 3.0 s, when the name starts being written
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
FPS, SECONDS, SR = 30, 5, 44100

# timeline (seconds) — shared by the page and the sound effects
GROUND = (0.25, 0.65)
SHOP = (0.65, 2.95)
WORD = (3.0, 4.0)
SWOOSH = (4.05, 4.4)
BOUNCE = (4.4, 4.9)

SCRIPT = f"""
<script>
const T = {{ground:{list(GROUND)}, shop:{list(SHOP)}, word:{list(WORD)}, swoosh:{list(SWOOSH)}, bounce:{list(BOUNCE)}}};
const clamp = x => Math.max(0, Math.min(1, x));
const ease = x => x < .5 ? 2*x*x : 1 - Math.pow(-2*x + 2, 2)/2;
const prog = (t, [a, b]) => clamp((t - a) / (b - a));
const NS = 'http://www.w3.org/2000/svg';

function setup() {{
  const svg = document.querySelector('svg');
  const shopG = svg.querySelector(':scope > g');
  const texts = [...svg.querySelectorAll('text')];
  const sign = texts[0], word = texts[texts.length - 1];
  const strokes = [...svg.querySelectorAll('path,rect,circle')].filter(e =>
      !e.closest('clipPath') && !e.closest('defs') && getComputedStyle(e).stroke !== 'none');
  const ground = strokes.find(e => e.parentNode === svg);
  const shop = strokes.filter(e => e !== ground);
  // a perfectly flat line has a zero-height box, so the default filter region clips it away
  const fu = svg.querySelector('#ink').cloneNode(true);
  fu.id = 'inkU'; fu.setAttribute('filterUnits', 'userSpaceOnUse');
  fu.setAttribute('x', 0); fu.setAttribute('y', 0); fu.setAttribute('width', 1200); fu.setAttribute('height', 800);
  svg.querySelector('defs').appendChild(fu);
  ground.setAttribute('filter', 'url(#inkU)');
  // swoosh under the name
  const sw = document.createElementNS(NS, 'path');
  sw.setAttribute('d', 'M 430,660 Q 600,690 790,652');
  for (const [k, v] of Object.entries({{fill:'none', stroke:'#C0392B', 'stroke-width':5, 'stroke-linecap':'round', filter:'url(#ink)'}}))
    sw.setAttribute(k, v);
  svg.appendChild(sw);
  // reveal masks for the two texts
  const clips = [sign, word].map((t, i) => {{
    const b = t.getBBox(), cp = document.createElementNS(NS, 'clipPath'), r = document.createElementNS(NS, 'rect');
    cp.id = 'reveal' + i; r.setAttribute('x', b.x - 10); r.setAttribute('y', b.y - 20);
    r.setAttribute('height', b.height + 40); r.setAttribute('width', 0);
    cp.appendChild(r); t.parentNode.insertBefore(cp, t); t.setAttribute('clip-path', `url(#${{cp.id}})`);
    return {{t, r, b}};
  }});
  // sequence: shop strokes in drawing order, sign text slotted in after the fascia box
  const seq = shop.map(e => ({{e, len: e.getTotalLength()}}));
  seq.splice(1, 0, {{text: clips[0], len: 260}});
  const total = seq.reduce((s, x) => s + x.len, 0);
  let acc = 0;
  for (const s of seq) {{ s.a = acc / total; acc += s.len; s.b = acc / total; }}
  // pen
  const pen = document.createElementNS(NS, 'g');
  pen.innerHTML = '<g filter="url(#ink)" stroke="#C0392B" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">'
    + '<path d="M 0,0 L 10,-20 L 70,-140 L 92,-129 L 32,-9 Z" fill="#FBF7EF"/>'
    + '<path d="M 0,0 L 10,-20 L 32,-9 Z" fill="#C0392B"/><path d="M 62,-124 L 84,-113"/></g>';
  svg.appendChild(pen);
  return {{svg, shopG, ground, seq, clips, sw, pen, swLen: sw.getTotalLength(), gLen: ground.getTotalLength()}};
}}

function dash(e, len, p) {{
  e.style.strokeDasharray = `${{len}} ${{len + 2}}`;
  e.style.strokeDashoffset = len * (1 - p);
  e.style.visibility = p > 0 ? 'visible' : 'hidden';
  if (e.getAttribute('fill') && e.getAttribute('fill') !== 'none') e.style.fillOpacity = p >= 1 ? 1 : 0;
}}

function frame(t) {{
  const S = setup();
  const seed = 7 + Math.floor(t * 30 / 4) % 3;               // boiling ink
  document.querySelectorAll('#ink feTurbulence, #inkU feTurbulence').forEach(f => f.setAttribute('seed', seed));
  let penAt = null;
  const toRoot = (e, pt) => pt.matrixTransform(e.getCTM());

  const pg = ease(prog(t, T.ground));
  dash(S.ground, S.gLen, pg);
  if (pg > 0 && pg < 1) penAt = toRoot(S.ground, S.ground.getPointAtLength(S.gLen * pg));

  const ps = prog(t, T.shop);
  for (const s of S.seq) {{
    const p = clamp((ps - s.a) / (s.b - s.a));
    if (s.e) {{
      dash(s.e, s.len, p);
      if (p > 0 && p < 1) penAt = toRoot(s.e, s.e.getPointAtLength(s.len * p));
    }} else {{
      const c = s.text; c.r.setAttribute('width', (c.b.width + 20) * p);
      if (p > 0 && p < 1) penAt = toRoot(c.t, new DOMPoint(c.b.x + c.b.width * p, c.b.y + c.b.height * (.55 + .25 * Math.sin(p * 40))));
    }}
  }}

  const pw = prog(t, T.word), W = S.clips[1];
  W.r.setAttribute('width', (W.b.width + 20) * pw);
  if (pw > 0 && pw < 1) penAt = new DOMPoint(W.b.x + W.b.width * pw, W.b.y + W.b.height * (.5 + .28 * Math.sin(pw * 70)));

  const pz = ease(prog(t, T.swoosh));
  dash(S.sw, S.swLen, pz);
  if (pz > 0 && pz < 1) penAt = S.sw.getPointAtLength(S.swLen * pz);

  if (penAt) {{
    S.pen.style.visibility = 'visible';
    S.pen.setAttribute('transform', `translate(${{penAt.x}},${{penAt.y}})`);
  }} else if (t > T.swoosh[1]) {{              // pen exits up and to the right
    const q = ease(clamp((t - T.swoosh[1]) / .4));
    S.pen.setAttribute('transform', `translate(${{790 + 400 * q}},${{652 - 500 * q}})`);
  }} else S.pen.style.visibility = 'hidden';

  // little squash-and-stretch hop once everything is drawn
  const pb = prog(t, T.bounce);
  const hop = Math.sin(pb * Math.PI) * 26, sq = pb > 0 && pb < 1 ? .06 * Math.sin(pb * Math.PI * 2) : 0;
  S.shopG.setAttribute('transform', `translate(600,${{470 - hop}}) scale(${{1.15 * (1 + sq)}},${{1.15 * (1 - sq)}})`);
}}
const HP = new URLSearchParams(location.hash.slice(1));
document.fonts.ready.then(() => frame(parseFloat(HP.get('t') || '5')));
</script>"""

src = open(os.path.join(HERE, "..", "options", "hand-drawn-v2", "8-red-pen.html")).read()
html = src.replace("</body>", SCRIPT + "</body>")
page = os.path.join(HERE, "intro.html")
open(page, "w").write(html)

frames = os.path.join(SCRATCH, "cs-frames")
os.makedirs(frames, exist_ok=True)
def render(i):
    out = os.path.join(frames, f"{i:04d}.png")
    subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
                    f"--user-data-dir={SCRATCH}/cs-anim-{i % 6}", "--virtual-time-budget=4000",
                    "--force-device-scale-factor=1.6", "--window-size=1200,800", f"--screenshot={out}",
                    f"file://{page}#t={i / FPS:.4f}"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return os.path.exists(out)
only = os.environ.get("ONLY")     # e.g. ONLY=0,30,60 to spot-check frames
idx = [int(x) for x in only.split(",")] if only else range(FPS * SECONDS)
with ThreadPoolExecutor(6) as ex:
    print("frames:", sum(ex.map(render, idx)))
if only:
    sys.exit()

# pen-scratch sound: band-limited noise, wobbling in loudness, only while the pen is moving
random.seed(1)
buf = [0.0] * (SR * SECONDS)
lp = hp = prev = 0.0
for (a, b), gain in [(GROUND, .5), (SHOP, .45), (WORD, .6), (SWOOSH, .5)]:
    for k in range(int(a * SR), int(b * SR)):
        x = (k / SR - a) / (b - a)
        env = min(1, x * 12, (1 - x) * 12) * (0.55 + 0.45 * abs(math.sin(k / SR * 2 * math.pi * 7.3)))
        n = random.uniform(-1, 1)
        lp += 0.35 * (n - lp)              # low-pass
        hp = lp - prev; prev = lp          # then high-pass -> papery band
        buf[k] += gain * env * hp
# soft pop for the bounce landing
land = BOUNCE[1] - .02
for k in range(int(.12 * SR)):
    x = k / SR
    buf[int(land * SR) + k] += .35 * math.sin(2 * math.pi * (120 - 300 * x) * x) * math.exp(-x * 30)
sfx = os.path.join(SCRATCH, "cs-sfx.wav")
with wave.open(sfx, "w") as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, v)) * 32000)) for v in buf))

vid = ["-framerate", str(FPS), "-i", os.path.join(frames, "%04d.png")]
venc = ["-vf", "scale=1920:1080:flags=lanczos", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "16", "-preset", "slow"]
out = os.path.join(HERE, "corner-shop-intro.mp4")
subprocess.run([FFMPEG, "-loglevel", "error", "-y", *vid,
                "-ss", str(MUSIC_START), "-t", str(SECONDS), "-i", MUSIC, "-i", sfx,
                "-filter_complex",
                "[1:a]afade=t=in:st=0:d=0.4,afade=t=out:st=4.3:d=0.7,volume=0.8[m];"
                "[2:a]aformat=channel_layouts=stereo,volume=1.6[s];"
                "[m][s]amix=inputs=2:normalize=0,alimiter=limit=0.95,loudnorm=I=-14:TP=-1.5[a]",
                "-map", "0:v", "-map", "[a]", *venc, "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
                "-t", str(SECONDS), "-movflags", "+faststart", out], check=True)
silent = os.path.join(HERE, "corner-shop-intro-silent.mp4")
subprocess.run([FFMPEG, "-loglevel", "error", "-y", *vid, *venc, "-movflags", "+faststart", silent], check=True)
print("wrote", out, "and", silent)
