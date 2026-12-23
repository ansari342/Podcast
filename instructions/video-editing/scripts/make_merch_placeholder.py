"""Placeholder merch picture (black tee, yellow '3 IDIOTS'). Replace edit/assets/merch.png with the real merch photo
(PNG with transparent background works best) and re-render - the episode puts it on each person's hand."""
import os, sys
from PIL import Image, ImageDraw
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build as B
S = 4
w, h = 600 * S, 640 * S
im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
d = ImageDraw.Draw(im)
tee = [(170, 40), (240, 40), (265, 85), (335, 85), (360, 40), (430, 40), (590, 160), (520, 260), (470, 220),
       (470, 620), (130, 620), (130, 220), (80, 260), (10, 160)]
d.polygon([(x * S, y * S) for x, y in tee], fill=(22, 22, 26, 255))
d.line([(x * S, y * S) for x, y in tee + [tee[0]]], fill=(60, 60, 68, 255), width=6 * S)
d.arc([240 * S, 10 * S, 360 * S, 110 * S], 20, 160, fill=(60, 60, 68, 255), width=6 * S)
f1, f2 = B.gfont(150 * S), B.gfont(64 * S)
for txt, f, y in (("3", f1, 210), ("IDIOTS", f2, 380)):
    tw = d.textlength(txt, font=f)
    d.text(((w - tw) / 2, y * S), txt, font=f, fill=B.YELLOW + (255,))
im = im.resize((600, 640), Image.LANCZOS)
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets", "merch.png")
im.save(out)
print("saved", out)
