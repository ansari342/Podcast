"""Episode 4 YouTube thumbnail (1280x720), in Ep 2's style: big two-line text top-left, the main face large on the
right fading into a dark left side, the other host as a tilted photo inset bottom-left."""
import os, subprocess
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__)); PROJ = os.path.dirname(HERE)
FF = os.path.join(PROJ, "tools/bin/ffmpeg")
OUT = os.path.join(PROJ, "output/youtube/Thumbnail - 15 dollars vs zombies.jpg")
W, H = 1280, 720
SHIFT = {"omar": 0.05, "ahsan": 0.04}          # camera time = episode time - mic_off - cam_off


def frame(who, ep_t):
    p = os.path.join(HERE, "work", f"thumb_{who}_{ep_t:.2f}.png")
    if not os.path.exists(p):
        subprocess.run([FF, "-v", "error", "-y", "-ss", f"{ep_t - SHIFT[who]:.3f}", "-i",
                        os.path.join(HERE, "work/src", f"cam_{who}.mp4"), "-frames:v", "1", p], check=True)
    return Image.open(p).convert("RGB")


def text(d, xy, s, size, fill):
    f = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial Black.ttf", size)
    d.text(xy, s, font=f, fill=fill, stroke_width=max(size // 14, 6), stroke_fill="black")
    return d.textbbox(xy, s, font=f, stroke_width=max(size // 14, 6))


bg = Image.new("RGB", (W, H), (16, 16, 20))
# main face: Omar laughing ("I hate everyone"), cropped around his face and placed right
om = frame("omar", 1971.6)
cx, cy, side = 1000, 470, 860                     # crop square in the 1920x1080 source
om = om.crop((cx - side // 2, cy - side // 2, cx + side // 2, cy + side // 2)).resize((H, H), Image.LANCZOS)
mask = Image.new("L", (H, H), 255)
md = ImageDraw.Draw(mask)
for x in range(220):                               # fade the left edge into the dark background
    md.line([(x, 0), (x, H)], fill=int(255 * x / 220))
bg.paste(om, (W - H, 0), mask)
# inset: Ahsan laughing with his hand up, as a white-bordered photo
ah = frame("ahsan", 1255.5)
ah = ah.crop((90, 190, 470, 475)).resize((300, 225), Image.LANCZOS)
card = Image.new("RGB", (ah.width + 20, ah.height + 20), "white")
card.paste(ah, (10, 10))
card = card.convert("RGBA").rotate(-4, expand=True, resample=Image.BICUBIC, fillcolor=(0, 0, 0, 0))
shadow = Image.new("RGBA", (card.width + 60, card.height + 60), (0, 0, 0, 0))
ImageDraw.Draw(shadow).rectangle([30, 30, card.width + 30, card.height + 30], fill=(0, 0, 0, 150))
shadow = shadow.filter(ImageFilter.GaussianBlur(10))
bg.paste(shadow, (36, 408), shadow)
bg.paste(card, (56, 428), card)
d = ImageDraw.Draw(bg)
b1 = text(d, (50, 26), "$15", 190, (255, 214, 10))
text(d, (50, b1[3] - 6), "VS ZOMBIES", 104, "white")
bg.save(OUT, quality=92)
print("wrote", OUT)
