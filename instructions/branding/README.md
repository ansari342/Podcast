# Logos, icons and visual identity

## Current identity: Broken Clocks doodle

The Broken Clocks logo is a **hand-drawn doodle character**: a round alarm clock with bells, a face, and stick legs, drawn in wobbly black ink with soft watercolour washes, on a light gray rounded card, next to the name in handwriting.

Files in [broken-clocks/](broken-clocks/):

| File | Use | Size |
|---|---|---|
| `logo-horizontal.png` | Main logo on the gray card | wide |
| `logo-horizontal-white.png` / `-transparent.png` | On white / over other artwork | wide |
| `logo-stacked.png` | Square-ish placements | stacked |
| `avatar.png`, `avatar-square.png` | YouTube / social profile picture | square |
| `youtube-banner.png` | Channel banner | 2560×1440 |
| `character-pose-a.png`, `-b.png` | The clock character mid-step, for stickers, thumbnails, animation | |
| `build.py` | Regenerates every file above from SVG with headless Chrome | |

### How the style was chosen

- Ahsan **did not like the first, clean vector logo** (`rejected-and-explored/first-logo-rejected.png`).
- He then asked for several styles, **one of them handwritten**. Options made: handwritten, retro, digital, minimal and doodle (`rejected-and-explored/`).
- He shared a reference he loved: a hand-drawn lantern doodle with stick legs, wobbly ink, a single watercolour accent, on a gray rounded card. He chose the **doodle character**.

### Style rules for new assets

- **Line:** near-black ink `#1a1a1a`, stroke ~6 px at 1200 px wide, round caps and joins. Run every line through a slight displacement so it wobbles like a pen line. In SVG: `feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2"` → `feDisplacementMap scale="5"`.
- **Colour:** watercolour washes, not flat fills. Soft blobs of colour behind the lines (`feTurbulence` + `feDisplacementMap scale 26–30` + `feGaussianBlur 5–6`, opacity ~0.5). Broken Clocks uses orange `#F6B26B` and yellow `#FFD966` inside a white clock face. Keep colour to one or two accents.
- **Background:** light gray rounded card `#EDEDEB` (corner radius ~56 px at 1200 px), or white/transparent.
- **Lettering:** handwriting. Broken Clocks uses **Caveat 700** (Google Fonts).
- **Character:** simple shapes, a little lopsided on purpose, stick legs with small flat feet, expressive but minimal face.
- **Animation:** make the ink "boil" by changing the turbulence seed every 4 frames, like a hand-drawn cartoon.
- Avoid gradients, glossy 3D, drop-shadow-heavy "AI" looks and long text.

## Corner Shop explorations

Corner Shop is the other name Ahsan liked. Three rounds of logos were made ([corner-shop/](corner-shop/)), and each round's choice shows his taste:

1. **Five different styles** (`explored/round1-five-styles.png`): doodle, neon, shopfront sign, receipt, minimal. **He picked the doodle** (a little shop with a striped awning on stick legs).
2. **Doodle iterations** (`explored/round2-doodle-iterations.png`): corner building, shopkeeper with a face, three hosts in the window, hanging sign, round badge. He wanted more range than this: *"No give me different hand drawn versions. Try different colors, different shapes, with and without legs, etc."*
3. **Eight hand-drawn directions** (`explored/round3-hand-drawn-directions.png`): awning only, tall bodega, arched, cottage, chalkboard, sticker, speech bubble, red pen. **He picked the red pen version** (`red-pen-chosen.png`).

The **red pen** direction: a single colour (red `#C0392B`) line drawing of a little shopfront on cream paper `#FBF7EF`. No fills, no legs, thin wobbly pen lines (stroke 4), a scalloped awning, a window and door, a ground line, and "corner shop" in **Shadows Into Light** both on the sign and underneath. `hand-drawn-build.py` regenerates all eight directions.

Note: in the static red-pen PNG the ground line under the shop doesn't render (a perfectly flat line has a zero-height filter box; fix by giving that line a filter with `filterUnits="userSpaceOnUse"`, as the animation script does).

## Earlier identity (Three Idiots era)

The original intro proposal ([three-idiots-era/intro-credits-proposal.json](three-idiots-era/intro-credits-proposal.json)) used "THREE IDIOTS" in Helvetica Neue Bold caps, white on black, with red `#E63946` and yellow `#FFD166` accents, and flat 2D cartoon heads with thick outlines. It's superseded by Broken Clocks but shows the intended energy.

## In-video graphics

Episode graphics follow a separate "game show" style (yellow `#FFD60A` pills, SF Compact Rounded Black, dark `#0F0F12` banners, per-host score-card colours). That's documented in [../video-editing/SKILL.md](../video-editing/SKILL.md) §3.

## How to deliver logo work

- Build designs as HTML/SVG and render PNGs with headless Chrome at 2x (`--force-device-scale-factor=2`, `--virtual-time-budget` long enough for Google Fonts to load). Keep a `build.py` so every asset can be regenerated.
- Always send a **contact sheet** of all options plus the individual PNGs, and label each option with a number and a short name.
- Once he picks one, offer the full set: horizontal and stacked logos, transparent versions, profile picture, YouTube banner (2560×1440, keep the important part inside the 1546×423 safe area).
