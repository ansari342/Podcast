# Animated intros

## What Ahsan wants

- **Short: about 5 seconds**, fully animated (nothing filmed), playing at the start of every episode so it becomes the show's signature. Inspiration: the **FRDi Show** and **The Basement Yard** intros (a sting, not a credits sequence; the logo is the hero; playful and a little dumb).
- **Characters that actually move.** On the Broken Clocks intro: *"I want the legs to actually walk and be more animated."* A slide-in or a bob isn't enough. Use a real walk cycle (planted stance foot, lifted swing foot, knees).
- **Music on it.** Use one of his saved tracks, and when he's choosing, **render the same animation with several different 5-second tracks** so he can compare (*"Use different 5 sec tracks I want to hear a few different options"*).
- **Several versions to compare.** For the Corner Shop red-pen intro he wanted variations: with a pencil drawing it, without the pencil, with colour filling in, without fills, and the filled version on different tracks. He liked the first (pencil) version best.

## Broken Clocks intro (current show)

Files in [broken-clocks/intro-animation/](broken-clocks/intro-animation/):

- `intro2.html`: the animation. The doodle clock walks in (8 steps), skids to a stop while its hands spin, does a boing jump, stomps its bells, scoots aside, then taps its foot while the name writes in. Timing is driven by `#t=<seconds>&step=<step length>`, so the whole thing can be retimed to any tempo.
- `render2.py`: renders 150 frames (30 fps, 1920×1080) and mixes music plus synthesized sound effects (boing, alarm bell, last tock).
- `analyze_tracks.py`: for any track, estimates the BPM, picks a step length that's a beat multiple near 0.215 s, and finds the biggest drop, snapped to a kick. Run with a Python that has numpy.
- `render_options.py`: renders one MP4 per track, each retimed so **the boing lands on the track's drop** and the steps land on the beat, all levelled to −14 LUFS.

Versions made: one on the Mawlaya trap remix, plus five options (Zayed Al Wafa nasheed, Getaway Powder, Turtle Time, Welcome, Like That). He hadn't picked a final track at the time of writing.

## Corner Shop red-pen intro (explored)

Files in [corner-shop/intro-animation/](corner-shop/intro-animation/):

- `build.py` (**v1, his favourite**): a small red pencil draws the ground line, then the shop line by line (sign box, sign lettering, awning, window, door, walls), writes "corner shop" underneath, adds an underline swoosh, and exits; the shop hops at the end. Pen-scratch sounds while it moves; "Like That" with the drop at 3.0 s as the name is written. Also renders a silent copy.
- `build_v2.py`: no pencil. Lines draw themselves several at a time, then colour fills in (awning stripes paint down one by one, window glows yellow, door fills pink), the name traces in outline then fills. Soft rising plucks per stripe. Run with `NOFILL=1` for **v3** (no colour, lines only).
- `remix_v2.py`: re-scores the filled v2 with other library tracks (Turtle Time, Getaway Powder), drop at 3.0 s.

## How they're built (so you can make new ones)

1. Write the animation as one HTML page with inline SVG and a `frame(t)` function that sets every element's state for time `t` (read from the URL hash). No CSS animations or timers, so every frame is deterministic.
2. Render each frame with headless Chrome: `--headless=new --screenshot --window-size=1200,800 --force-device-scale-factor=1.6 --virtual-time-budget=4000 file://…/intro.html#t=<sec>`, 6 in parallel, each worker with its own `--user-data-dir` (two Chromes sharing a profile fail).
3. Line drawing: `stroke-dasharray` / `stroke-dashoffset` from `getTotalLength()`. For text, grow `stroke-dasharray` per glyph, then fade the fill in.
4. Synthesize small sound effects in Python (numpy or plain math) and mix with ffmpeg: music fade in/out, `amix`, `alimiter`, `loudnorm=I=-14:TP=-1.5`. Scale to 1920×1080 with lanczos, H.264 CRF 16, AAC 192k.
5. Check a grid of frames (ffmpeg `xstack`) before sending, and say you haven't listened to the audio if you haven't.

Music licensing for intros: see [../music/README.md](../music/README.md).
