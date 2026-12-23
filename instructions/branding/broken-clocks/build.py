"""Build the Broken Clocks doodle logo set.

Writes one HTML page per asset into ./html, then renders each to PNG in this
folder with headless Chrome. Run:  python3 build.py
"""
import os, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
HTML = os.path.join(HERE, "html")
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
GRAY = "#EDEDEB"
INK = "#1a1a1a"

LEGS = {
    # pose A: left leg straight, right knee bent (mid-step)
    "a": '<path d="M -30,107 L -36,186 l -18,3"/><path d="M 30,107 L 40,148 L 30,186 l 19,1"/>',
    # pose B: the other leg bent
    "b": '<path d="M -30,107 L -42,146 L -32,186 l -19,1"/><path d="M 30,107 L 36,186 l 18,3"/>',
}

def defs(pose="a"):
    return f'''<defs>
 <filter id="ink" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="7"/><feDisplacementMap in="SourceGraphic" scale="5"/></filter>
 <filter id="wash" x="-50%" y="-50%" width="200%" height="200%"><feTurbulence type="fractalNoise" baseFrequency="0.02" numOctaves="3" seed="3" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="30"/><feGaussianBlur stdDeviation="6"/></filter>
 <g id="clock">
  <circle cx="0" cy="0" r="110" fill="#FFFFFF" filter="url(#ink)"/>
  <ellipse cx="-14" cy="14" rx="66" ry="58" fill="#F6B26B" opacity=".5" filter="url(#wash)"/>
  <ellipse cx="18" cy="-22" rx="34" ry="28" fill="#FFD966" opacity=".55" filter="url(#wash)"/>
  <g filter="url(#ink)" fill="none" stroke="{INK}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">
   <path d="M -112,-58 A 46 46 0 0 1 -52,-114 Z" fill="#fff"/>
   <path d="M 112,-58 A 46 46 0 0 0 52,-114 Z" fill="#fff"/>
   <circle cx="0" cy="0" r="110"/>
   <path d="M 0,-110 L 0,-128"/><circle cx="0" cy="-136" r="8"/>
   <path d="M 0,-90 L 0,-76 M 0,76 L 0,90 M -90,0 L -76,0" stroke-width="5"/>
   <path d="M 109,-18 L 84,-8 L 93,6 L 70,16"/>
   <path d="M 109,-18 l 18,-12 l -7,-13 l 20,-9 l -7,-13 l 20,-7" stroke-width="5"/>
   <path d="M 0,0 L -42,-30" stroke-width="8"/>
   <path d="M 0,0 L 8,68" stroke-width="5"/>
   {LEGS[pose]}
  </g>
  <circle cx="0" cy="0" r="6" fill="{INK}"/>
 </g>
</defs>'''

def wordmark(x, y1, y2, size, anchor="start", swash=None):
    sw = ""
    if swash:
        cx, cy, rx = swash
        sw = f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{size*0.2:.0f}" fill="#F6B26B" opacity=".45" filter="url(#wash)"/>'
    return f'''{sw}<g font-family="Caveat" font-weight="700" fill="{INK}" filter="url(#ink)" text-anchor="{anchor}">
  <text x="{x}" y="{y1}" font-size="{size}">broken</text>
  <text x="{x}" y="{y2}" font-size="{size}">clocks</text></g>'''

def page(w, h, body, bg=GRAY, radius=0, pose="a"):
    rect = f'<rect width="{w}" height="{h}" rx="{radius}" fill="{bg}"/>' if bg else ""
    return f'''<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Caveat:wght@700&display=block" rel="stylesheet">
<style>html,body{{margin:0;overflow:hidden;background:transparent}}</style></head><body>
<svg width="{w}" height="{h}" viewBox="0 0 {w} {h}" style="display:block">{defs(pose)}{rect}{body}</svg></body></html>'''

def horizontal(ox=0, oy=0, s=1.0):
    return (f'<g transform="translate({ox} {oy}) scale({s})">'
            '<use href="#clock" transform="translate(320 270) rotate(-4)"/>'
            + wordmark(560, 265, 405, 170, swash=(770, 385, 210)) + '</g>')

ASSETS = {
    # name: (width, height, html)
    "logo-horizontal":        (1200, 600, page(1200, 600, horizontal())),
    "logo-horizontal-transparent": (1200, 600, page(1200, 600, horizontal(), bg=None)),
    "logo-horizontal-white":  (1200, 600, page(1200, 600, horizontal(), bg="#FFFFFF")),
    "logo-stacked":           (800, 1000, page(800, 1000,
        '<use href="#clock" transform="translate(400 330) rotate(-4) scale(1.2)"/>'
        + wordmark(400, 735, 870, 165, anchor="middle", swash=(400, 850, 200)))),
    "avatar":                 (600, 600, page(600, 600,
        '<use href="#clock" transform="translate(300 300) rotate(-4) scale(1.15)"/>', radius=70)),
    "avatar-square":          (600, 600, page(600, 600,
        '<use href="#clock" transform="translate(300 300) rotate(-4) scale(1.15)"/>')),
    # YouTube banner: 2560x1440, everything inside the 1546x423 safe area in the middle
    "youtube-banner":         (2560, 1440, page(2560, 1440, horizontal(1280 - 600*0.98, 720 - 300*0.98 + 8, 0.98))),
    "character-pose-a":       (400, 440, page(400, 440,
        '<use href="#clock" transform="translate(200 230) rotate(-4) scale(1.0)"/>', bg=None, pose="a")),
    "character-pose-b":       (400, 440, page(400, 440,
        '<use href="#clock" transform="translate(200 230) rotate(-4) scale(1.0)"/>', bg=None, pose="b")),
}

os.makedirs(HTML, exist_ok=True)
for name, (w, h, html) in ASSETS.items():
    hp = os.path.join(HTML, f"{name}.html")
    open(hp, "w").write(html)
    subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
                    "--virtual-time-budget=6000", "--default-background-color=00000000",
                    "--force-device-scale-factor=2", f"--window-size={w},{h}",
                    f"--screenshot={os.path.join(HERE, name + '.png')}", f"file://{hp}"],
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
    print("rendered", name)
