# Video editing

[SKILL.md](SKILL.md) is the complete playbook: a copy of the podcast editing skill as of 22 Dec 2026, built from Ahsan's notes on Episodes 1–4. Read it in full before editing. `scripts/` holds the pipeline it refers to. This page is a summary plus his standing preferences.

## Inputs

Each episode folder (`ep N/ep N (YYYY-MM-DD)/`) has, per person, `<Name> - Mic (cleaned).wav` and/or `Mic (raw).wav` and `<Name> - Camera.webm`, plus `Everyone - Episode video.webm` and `markers.json`. Recordings can be split into parts; ask which part is real.

## Pipeline (scripts/)

1. `episode.json`: people, mic files, offsets, camera quirks. Fill in first.
2. `prep.py`: constant-frame-rate sources, 16 kHz audio, sync curves.
3. `transcribe_words.py`: Whisper word timestamps per mic.
4. Audio: `voice_clean.py` → (`deepfilter.py` for a noisy mic) → `derustle.py` → `voice_eq.py`.
5. `edl.json` (generator example: `make_edl_example_ep4.py`) → `build.py` renders the episode.
6. `shorts.json` (`make_shorts_example_ep4.py`) → `shorts.py` renders the Shorts (`SHORTS_MODE=full` for the full-screen default). `facetrack.py` first for face-following crops.
7. Checks: `review_cuts.py`, `muted_words_report.py`, `gfx_coverage.py`, `check_render.py`, `check_text_placement.py`, `check_framing.py`, plus `silencedetect` / `blackdetect` / `freezedetect` on every render.
8. `make_thumbnail_example_ep4.py`, then `youtube_upload.py` (needs OAuth files that aren't included here).

Tools: ffmpeg, a Python venv with numpy/Pillow/opencv-headless, mlx-whisper (large-v3-turbo) in a Python 3.12 venv, Apple Vision (`facetrack.swift`) for face tracking, DeepFilterNet 3 for noisy mics. `auto-edit.md` describes a folder watcher on Ahsan's Mac that starts a draft edit when a new recording lands.

## The most important rules

- **One cohesive story.** Every game keeps its setup, its turn and its payoff. Read the cut transcript as a viewer who wasn't there.
- **Tight but not gutted.** Cut dead air, directions, logistics and name talk; keep explanations, debates, roasts and funny tangents. When unsure, keep it.
- **Never clip a word; no pause over ~0.5 s** unless it's a deliberate beat. Check cut edges against the speaker's own mic energy, never Whisper timestamps alone.
- **Audio is full on or full off**: mute filler talk-over, keep real crosstalk, never duck laughs. Master −14 LUFS for video, −16 for podcast audio, true peak ≤ −1.5 dB.
- **If someone is on screen, they're audible; replies and laughs get shown.** Two-shots keep heads level.
- **Score card after every game, swipe + whoosh into every game and round**, with a spoken lead-in from the recording.

## Shorts: his standing preferences (from the Ep 4 review rounds)

- **Full-screen layout is the default** (*"I like full screen the best"*): the video fills 9:16 and text sits over the picture.
- **Keep text off faces** (*"Dont cover faces when you can avoid it"*).
- **Minimal text** (*"remove any unnecessary text make it simpler"*, *"simplify the text so it looks cleaner"*). A label is one short line and appears only when it adds something the title and captions don't: a budget, the options, the pick, a reveal.
- **First 3 seconds:** pristine audio, a hook that opens a curiosity loop, simple visuals. Game Shorts open with the game's name and premise in the host's own words.
- **Variety** (*"I don't love the shorts. Some are ok but I want more diversity"*): mix hot takes, debates, absurd theories, rants, bloopers, play-along game rounds and local debate bait. The pre-show chat is a good source (flag those for veto).
- **Rank every Short on virality potential** in `output/shorts/RANKING.md`, best first, score out of 10, one line on why, and say which to skip.
- **Audio cleanup must not chop laughs or words** (*"audio gets cut"*). After any noise-reduction change, measure known laughs against the clean mic. Jacket rustle has to go (*"there's so much noise coming from Omar's jacket"*).
- Proofread every caption after every render.

## Working with Ahsan

He watches drafts and sends short notes; apply them all in the next pass, list what changed with timestamps, and send the episode first and Shorts after. Show the plan and get approval before any big render. Keep previous edit lists as backups. He likes ✓/✗ verdicts and the game lineup in the intro; he doesn't want ticks on every badge, aggressive "um" removal, or an end card.
