# Music

## Library

| Track | Where | Feel | Licence status |
|---|---|---|---|
| Mawlaya Ya Salli Wa Sallim (Trap Remix), Maher Zain | `ep 1/audio/mawlaya-trap-remix.mp3` | Hard trap with nasheed melody, ~144 BPM | **Copyrighted** |
| Liyakun Yawmuka (Extended Nasheed Remix), Zayed Al Wafa | `ep 1/audio/zayed-al-wafa-nasheed-remix.mp3` | Nasheed over a beat, ~115 BPM | **Copyrighted** |
| Getaway Powder, DJ Freedem | `podcast old/` | Punchy, big drop, ~136 BPM | Likely YouTube Audio Library |
| Turtle Time, Verified Picasso | `podcast old/` | Laid-back bounce, ~77 BPM | Likely YouTube Audio Library |
| Welcome, Anno Domini Beats | `podcast old/` | Boom-bap swagger, ~88 BPM | Likely YouTube Audio Library |
| Like That, Anno Domini Beats | `podcast old/` | Smooth chill hip-hop, ~99 BPM | Likely YouTube Audio Library |
| Cash Machine (Anno Domini Beats), Brighton Ave. / Springdale Ave. (Audiobinger), Dyalla (Benji), As Colorful As Ever / Only Knows / Warm Up Suit (Broke For Free), Flight To Tunisia / Much Higher (Causmic) | `podcast old/` | Mixed | Likely free-use; not yet tried |

"Likely" means these were used in the 2020 *2.5 Idiots* episodes and match YouTube Audio Library names. **Check each track's licence in the YouTube Audio Library before publishing**, including whether it needs attribution in the description.

## Rules

- **Episodes and Shorts:** never use copyrighted tracks (YouTube Content ID will claim or block the video). The skill's rule: high-quality music and SFX only; none is better than bad. The bed and whoosh made by `make_bed.py` / `make_whoosh.py` are placeholders; say so and offer licensed replacements.
- **The two nasheed remixes** were downloaded as mood references for the intro. Ahsan chose to keep them (and uploaded them to the GitHub repo after being told they're copyrighted). Tell him a version uses one of them, and recommend a royalty-free track for anything that goes on the channel.
- His **intro animation's music is the show's "title theme"**, used under score cards.
- Good sources for licensed music: YouTube Audio Library (free), Epidemic Sound / Artlist (subscription, many have short stinger cuts), a producer on BeatStars or Fiverr for an exclusive 5-second sting.

## Syncing music to an animation

Use [../branding/broken-clocks/intro-animation/analyze_tracks.py](../branding/broken-clocks/intro-animation/analyze_tracks.py): it prints BPM, a step length on the beat grid, the strongest drop (snapped to a kick) and the clip start that puts a chosen moment on the drop. Measured drops so far: Getaway Powder 55.70 s, Turtle Time 12.35 s, Welcome 54.80 s, Like That 33.96 s, Zayed Al Wafa ~9.33 s, Mawlaya ~113.9 s. Level every option to −14 LUFS so they can be compared fairly.
