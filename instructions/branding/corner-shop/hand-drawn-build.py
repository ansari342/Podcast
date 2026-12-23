"""Corner Shop: 8 more hand-drawn directions (shapes, palettes, legs / no legs, lettering).
Usage: python3 build.py <scratch_dir>
"""
import os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SCRATCH = sys.argv[1]
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
W, H = 1200, 800
FONTS = ["Caveat:wght@700", "Permanent+Marker", "Gochi+Hand", "Rock+Salt", "Caveat+Brush",
         "Kalam:wght@700", "Covered+By+Your+Grace", "Shadows+Into+Light"]

DEFS = '''<defs>
 <filter id="ink" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="7"/><feDisplacementMap in="SourceGraphic" scale="5"/></filter>
 <filter id="rough" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="3" seed="2"/><feDisplacementMap in="SourceGraphic" scale="8"/></filter>
 <filter id="chalk" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4" result="g"/>
  <feColorMatrix in="g" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.4 1.75" result="m"/>
  <feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="2" seed="9" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="6" result="d"/>
  <feComposite in="d" in2="m" operator="in"/></filter>
 <filter id="wash" x="-50%" y="-50%" width="200%" height="200%"><feTurbulence type="fractalNoise" baseFrequency="0.02" numOctaves="3" seed="3" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="26"/><feGaussianBlur stdDeviation="5"/></filter>
 <filter id="sticker" x="-30%" y="-30%" width="160%" height="160%">
  <feMorphology in="SourceAlpha" operator="dilate" radius="20" result="fat"/>
  <feFlood flood-color="#fff"/><feComposite in2="fat" operator="in" result="white"/>
  <feOffset in="fat" dx="0" dy="10" result="off"/><feFlood flood-color="#000" flood-opacity=".22"/><feComposite in2="off" operator="in" result="shadow"/>
  <feMerge><feMergeNode in="shadow"/><feMergeNode in="white"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
</defs>'''

def doc(body, bg):
    fam = "&".join("family=" + f for f in FONTS)
    return ('<!doctype html><html><head><meta charset="utf-8">'
            f'<link href="https://fonts.googleapis.com/css2?{fam}&display=block" rel="stylesheet">'
            '<style>html,body{margin:0;overflow:hidden}</style></head><body>'
            f'<svg width="{W}" height="{H}" viewBox="0 0 {W} {H}" style="display:block;background:{bg}">{DEFS}{body}</svg></body></html>')

def text(x, y, s, size, font, fill, anchor="middle", rot=0, extra=""):
    return (f'<text x="{x}" y="{y}" text-anchor="{anchor}" font-family="{font}" font-size="{size}" fill="{fill}" '
            f'transform="rotate({rot} {x} {y})" {extra}>{s}</text>')

class Shop:
    """Hand-drawn shop, origin = bottom centre. Configurable shape, palette and legs."""
    def __init__(self, cid, shape="box", w=240, hb=200, line="#1a1a1a", sw=6, filt="ink",
                 awn="#E06666", awn2="#fff", wall="#fff", sign="open", sign_font="Caveat", sign_size=36,
                 washes=(), legs=None, stripes=6, door=True, window=True, win_wash="#FFD966"):
        self.__dict__.update(locals())

    def st(self, extra=""):
        return (f'filter="url(#{self.filt})" fill="none" stroke="{self.line}" stroke-width="{self.sw}" '
                f'stroke-linecap="round" stroke-linejoin="round" {extra}')

    def awning(self, x0, x1, ytop, ybot):
        n = self.stripes; w = (x1 - x0) / n
        d = f"M {x0},{ytop} L {x1},{ytop} L {x1},{ybot}"
        for i in range(n):
            a, b = x1 - w * i, x1 - w * (i + 1)
            d += f" Q {(a + b) / 2:.1f},{ybot + 26} {b:.1f},{ybot}"
        d += " Z"
        bars = "".join(f'<rect x="{x0 + w * i:.1f}" y="{ytop - 2}" width="{w:.1f}" height="{ybot - ytop + 30}" '
                       f'fill="{self.awn if i % 2 == 0 else self.awn2}"/>' for i in range(n))
        divs = " ".join(f"M {x0 + w * i:.1f},{ytop} L {x0 + w * i:.1f},{ybot + 3}" for i in range(1, n))
        return (f'<clipPath id="{self.cid}"><path d="{d}"/></clipPath>'
                f'<g clip-path="url(#{self.cid})"><g opacity=".9" filter="url(#{self.filt})">{bars}</g></g>'
                f'<g {self.st()}><path d="{d}"/><path d="{divs}" stroke-width="{self.sw * .65}"/></g>')

    def legs_svg(self):
        if not self.legs: return ""
        h = self.w * .25
        d = {"walk": f"M {-h},0 C {-h - 2},30 {-h - 4},52 {-h - 8},78 L {-h - 34},82 M {h},0 C {h + 2},30 {h + 8},52 {h + 18},72 L {h + 44},66",
             "run": f"M {-h},0 L {-h - 40},40 L {-h - 76},34 M {h},0 L {h + 30},50 L {h + 10},84 L {h + 36},88",
             "stand": f"M {-h},0 L {-h - 2},76 L {-h - 28},78 M {h},0 L {h + 2},76 L {h + 28},78"}[self.legs]
        extra = ""
        if self.legs == "run":
            extra = (f'<path d="M {-self.w/2 - 40},-60 L {-self.w/2 - 110},-60 M {-self.w/2 - 30},-110 L {-self.w/2 - 90},-110 '
                     f'M {-self.w/2 - 50},-160 L {-self.w/2 - 100},-160" {self.st()} stroke-width="{self.sw * .7}"/>')
        return f'<path d="{d}" {self.st()}/>' + extra

    def svg(self, x, y, s=1, rot=0):
        w2, hb = self.w / 2, self.hb
        top = ""
        if self.shape in ("box", "tall"):
            top = (f'<rect x="{-w2 - 12}" y="{-hb - 56}" width="{self.w + 24}" height="56" fill="{self.wall}" filter="url(#{self.filt})"/>'
                   f'<path d="M {-w2 - 12},{-hb - 56} L {w2 + 12},{-hb - 56} L {w2 + 12},{-hb} L {-w2 - 12},{-hb} Z" {self.st()}/>'
                   + text(0, -hb - 16, self.sign, self.sign_size, self.sign_font, self.line))
        elif self.shape == "arch":
            top = (f'<path d="M {-w2},{-hb} A {w2} {w2 * .8} 0 0 1 {w2},{-hb} Z" fill="{self.wall}" filter="url(#{self.filt})"/>'
                   f'<path d="M {-w2},{-hb} A {w2} {w2 * .8} 0 0 1 {w2},{-hb}" {self.st()}/>'
                   + text(0, -hb - w2 * .3, self.sign, self.sign_size, self.sign_font, self.line))
        elif self.shape == "pitched":
            top = (f'<path d="M {w2 * .45},{-hb - 70} L {w2 * .45},{-hb - 130} L {w2 * .75},{-hb - 130} L {w2 * .75},{-hb - 40}" fill="{self.wall}" {self.st()}/>'
                   f'<path d="M {-w2 - 30},{-hb} L 0,{-hb - 140} L {w2 + 30},{-hb} Z" fill="{self.wall}" filter="url(#{self.filt})"/>'
                   f'<path d="M {-w2 - 30},{-hb} L 0,{-hb - 140} L {w2 + 30},{-hb} Z" {self.st()}/>'
                   + text(0, -hb - 34, self.sign, self.sign_size, self.sign_font, self.line))
        body = f'<rect x="{-w2}" y="{-hb}" width="{self.w}" height="{hb}" fill="{self.wall}" filter="url(#{self.filt})"/>'
        washes = "".join(f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" fill="{c}" opacity=".5" filter="url(#wash)"/>'
                         for cx, cy, rx, ry, c in self.washes)
        parts = ""
        if self.shape == "tall":
            dw = self.w * .44
            parts += f'<rect x="{-dw/2}" y="{-hb * .5}" width="{dw}" height="{hb * .5}"/><circle cx="{dw/2 - 12}" cy="{-hb * .25}" r="4" fill="{self.line}"/>'
            if self.window:
                washes += f'<ellipse cx="0" cy="{-hb * .7}" rx="{self.w * .3}" ry="26" fill="{self.win_wash}" opacity=".6" filter="url(#wash)"/>'
                parts += f'<rect x="{-self.w * .34}" y="{-hb * .8}" width="{self.w * .68}" height="{hb * .2}" rx="4"/>'
        else:
            if self.window:
                wx0, wx1, wy0, wy1 = -w2 + 20, -w2 + 20 + self.w * .4, -hb + 66, -hb + 66 + hb * .42
                washes += f'<ellipse cx="{(wx0 + wx1) / 2}" cy="{(wy0 + wy1) / 2}" rx="{self.w * .2}" ry="{hb * .18}" fill="{self.win_wash}" opacity=".6" filter="url(#wash)"/>'
                parts += (f'<rect x="{wx0}" y="{wy0}" width="{wx1 - wx0}" height="{wy1 - wy0}" rx="4"/>'
                          f'<path d="M {(wx0 + wx1) / 2},{wy0} L {(wx0 + wx1) / 2},{wy1} M {wx0},{(wy0 + wy1) / 2} L {wx1},{(wy0 + wy1) / 2}" stroke-width="{self.sw * .65}"/>')
            if self.door:
                dx0 = w2 - 20 - self.w * .32
                parts += (f'<rect x="{dx0}" y="{-hb + 60}" width="{self.w * .32}" height="{hb - 60}"/>'
                          f'<circle cx="{w2 - 34}" cy="{-hb * .35}" r="4" fill="{self.line}"/>')
        g = (body + top + washes + self.awning(-w2 - 16, w2 + 16, -hb, -hb + 44) +
             f'<g {self.st()}>{parts}<path d="M {-w2},{-hb + 46} L {-w2},0 L {w2},0 L {w2},{-hb + 46}"/></g>')
        return f'<g transform="translate({x},{y}) scale({s}) rotate({rot})">{self.legs_svg()}{g}</g>'

designs = []

# 1. Awning only, no building. Mustard + navy on cream paper, marker lettering.
a = Shop("a1", w=620, awn="#F1C232", awn2="#FDF8EC", line="#1F2A44", sw=7, stripes=8)
designs.append(("1-awning-only", doc(
    f'<g transform="translate(600,250)">{a.awning(-320, 320, -90, 20)}</g>'
    f'<path d="M 270,160 L 930,160" stroke="#1F2A44" stroke-width="7" stroke-linecap="round" filter="url(#ink)"/>'
    + text(600, 455, "corner shop", 150, "Permanent Marker", "#1F2A44", rot=-2)
    + text(600, 560, "games · chat · nonsense", 46, "Gochi Hand", "#B45F06")
    + '<path d="M 330,600 Q 600,625 870,596" fill="none" stroke="#F1C232" stroke-width="10" stroke-linecap="round" filter="url(#wash)"/>',
    "#FBF6EA")))

# 2. Tall skinny bodega, green awning, pink paper, legs, marker type beside it.
b = Shop("b1", shape="tall", w=180, hb=330, awn="#6AA84F", awn2="#fff", stripes=4, sign="24/7",
         sign_font="Permanent Marker", sign_size=34, legs="walk", win_wash="#F6B26B",
         washes=((-30, -40, 60, 30, "#C27BA0"),))
designs.append(("2-tall-bodega", doc(
    b.svg(360, 610, 1.05, -3)
    + text(800, 380, "corner", 140, "Permanent Marker", "#1a1a1a", rot=-4)
    + text(820, 520, "shop", 160, "Permanent Marker", "#6AA84F", rot=-4)
    + '<path d="M 640,560 Q 820,590 1010,540" fill="none" stroke="#1a1a1a" stroke-width="6" stroke-linecap="round" filter="url(#ink)"/>',
    "#F9E3E6")))

# 3. Arched roof, blue + orange, no legs, light blue paper.
c = Shop("c1", shape="arch", w=300, hb=210, awn="#E69138", awn2="#FFF2CC", sign="est. 2025",
         sign_font="Gochi Hand", sign_size=40, line="#073763", win_wash="#9FC5E8",
         washes=((0, -40, 110, 30, "#6FA8DC"),))
designs.append(("3-arched-no-legs", doc(
    c.svg(600, 470, 1.05, 0)
    + '<path d="M 320,480 L 880,480" stroke="#073763" stroke-width="6" stroke-linecap="round" filter="url(#ink)"/>'
    + text(600, 640, "Corner Shop", 130, "Gochi Hand", "#073763"),
    "#E3EEF8")))

# 4. Pitched-roof cottage, lilac, running legs with speed lines, Rock Salt.
d = Shop("d1", shape="pitched", w=240, hb=190, awn="#8E7CC3", awn2="#fff", stripes=6, sign="open",
         sign_font="Caveat", sign_size=34, legs="run", win_wash="#FFD966",
         washes=((0, -180, 90, 40, "#B4A7D6"), (-20, -30, 80, 26, "#93C47D")))
designs.append(("4-cottage-running", doc(
    d.svg(620, 470, 1.1, 6)
    + text(600, 690, "corner shop", 78, "Rock Salt", "#3D2B66", rot=-2),
    "#F1EEF8")))

# 5. Chalkboard: white chalk lines on a green board, coloured chalk awning, no legs.
e = Shop("e1", w=260, hb=200, line="#F4F4F0", sw=6, filt="chalk", awn="#F28B82", awn2="none", wall="none",
         sign="open late-ish", sign_font="Caveat", sign_size=36, win_wash="#FFE599")
designs.append(("5-chalkboard", doc(
    e.svg(600, 450, 1.1, 0)
    + text(600, 640, "corner shop", 128, "Caveat Brush", "#F4F4F0", extra='filter="url(#chalk)"')
    + text(600, 712, "~ a podcast ~", 40, "Caveat", "#FFE599", extra='filter="url(#chalk)"'),
    "#2F4A3A")))

# 6. Sticker: bright teal + yellow, die-cut white border, standing legs.
f = Shop("f1", w=240, hb=200, awn="#00A6A6", awn2="#FFE066", sign="open", sign_font="Permanent Marker",
         sign_size=32, legs="stand", win_wash="#FFE066", washes=((-10, -30, 90, 30, "#7ED6C8"),))
designs.append(("6-sticker", doc(
    f'<g filter="url(#sticker)">{f.svg(400, 470, 1.15, -8)}</g>'
    + '<g filter="url(#sticker)" transform="rotate(5 830 400)"><rect x="620" y="300" width="420" height="200" rx="40" fill="#FFE066"/>'
    + text(830, 380, "corner", 88, "Permanent Marker", "#1a1a1a") + text(830, 470, "shop", 88, "Permanent Marker", "#00A6A6") + '</g>',
    "#DDEFEF")))

# 7. Speech bubble: orange shop with legs shouting its own name.
g = Shop("g1", w=230, hb=190, awn="#E06C2B", awn2="#fff", sign="hi!", sign_font="Caveat", sign_size=40,
         legs="walk", win_wash="#F9CB9C", washes=((10, -30, 90, 30, "#76A5AF"),))
designs.append(("7-speech-bubble", doc(
    g.svg(380, 560, 1.15, -4)
    + '<path d="M 560,170 C 560,110 640,80 800,80 C 980,80 1080,110 1080,190 C 1080,270 990,300 800,300 C 730,300 690,296 650,290 L 560,350 L 590,280 C 565,262 560,230 560,170 Z" fill="#fff" filter="url(#ink)"/>'
    + '<path d="M 560,170 C 560,110 640,80 800,80 C 980,80 1080,110 1080,190 C 1080,270 990,300 800,300 C 730,300 690,296 650,290 L 560,350 L 590,280 C 565,262 560,230 560,170 Z" fill="none" stroke="#1a1a1a" stroke-width="6" stroke-linejoin="round" filter="url(#ink)"/>'
    + text(820, 222, "corner shop!", 80, "Kalam", "#1a1a1a", rot=-3, extra='font-weight="700"')
    + text(830, 620, "games · chat · nonsense", 44, "Covered By Your Grace", "#76A5AF"),
    "#FDF1E7")))

# 8. Single colour line drawing: red pen on cream, no fills, no legs.
h = Shop("h1", w=250, hb=200, line="#C0392B", sw=4, awn="none", awn2="none", wall="none",
         sign="corner shop", sign_font="Shadows Into Light", sign_size=34, win_wash="none")
designs.append(("8-red-pen", doc(
    h.svg(600, 470, 1.15, 0)
    + '<path d="M 340,474 L 860,474" stroke="#C0392B" stroke-width="4" stroke-linecap="round" filter="url(#ink)"/>'
    + text(600, 620, "corner shop", 110, "Shadows Into Light", "#C0392B"),
    "#FBF7EF")))

def shot(p, png, w, hh):
    subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
                    f"--user-data-dir={SCRATCH}/cs-profile", "--virtual-time-budget=7000",
                    "--force-device-scale-factor=2", f"--window-size={w},{hh}",
                    f"--screenshot={png}", "file://" + p], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

for name, html in designs:
    p = os.path.join(HERE, name + ".html")
    open(p, "w").write(html)
    shot(p, os.path.join(HERE, name + ".png"), W, H)
    print("rendered", name)

cells = "".join(f'<figure><img src="{n}.png"><figcaption>{n.replace("-", " ")}</figcaption></figure>' for n, _ in designs)
sheet = ('<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;background:#222;width:1800px;'
         'display:flex;flex-wrap:wrap;gap:20px;padding:20px;box-sizing:border-box;font:600 24px system-ui;color:#eee}'
         'figure{margin:0;width:567px}img{width:567px;border-radius:10px;display:block}figcaption{padding:6px 4px}</style>'
         f'</head><body>{cells}</body></html>')
sp = os.path.join(HERE, "contact-sheet.html")
open(sp, "w").write(sheet)
shot(sp, os.path.join(HERE, "contact-sheet.png"), 1800, 1310)
print("rendered contact sheet")
