# Podcast instructions (for agents)

This folder holds everything an agent needs to work on Ahsan's podcast: what the show is, how it's named and branded, how episodes and Shorts are edited, and how they're published. It was pulled together from the editing skill and from the notes and choices Ahsan made over many sessions. When this folder and a direct instruction from Ahsan disagree, follow Ahsan.

## Start here

| Read | When you're working on |
|---|---|
| [show-and-hosts.md](show-and-hosts.md) | Anything. Who the hosts are, the show's name history, tone, channel IDs |
| [naming.md](naming.md) | Show names, episode titles, Short titles |
| [branding/README.md](branding/README.md) | Logos, icons, avatars, banners, the hand-drawn style |
| [branding/intro-animation.md](branding/intro-animation.md) | Animated intros and stings |
| [music/README.md](music/README.md) | Picking music, licensing, syncing a track to an animation |
| [merch/README.md](merch/README.md) | Shirts and other merch |
| [video-editing/README.md](video-editing/README.md) | Editing an episode or making Shorts (summary + standing preferences) |
| [video-editing/SKILL.md](video-editing/SKILL.md) | The full editing playbook. This is the source of truth for editing. |
| [publishing/README.md](publishing/README.md) | Titles, descriptions, thumbnails, YouTube/Spotify scheduling |

## Rules that apply to everything

1. **Show options, then let Ahsan pick.** For names, logos, intros and music he wants several distinct choices side by side (usually 3 to 8), with a contact sheet or a short comparison table. He often picks one and asks for more variations of it.
2. **Hand-made, not AI-looking.** He rejected designs that "look AI generated" and a first logo that was too clean. Wobbly ink lines, simple shapes and plain handwriting land better than glossy gradients.
3. **Simple beats busy.** On merch, logos and on-screen text, he repeatedly asks to remove text and simplify.
4. **Story and context come first in video.** The episode tells one cohesive story, and every Short stands on its own. See the "Context is critical" section of the skill.
5. **Confirm before anything public or irreversible**: publishing, scheduling, uploads to the channel, deleting videos, downloads, account changes.
6. **Never put credentials in chat, docs or git.** The YouTube OAuth files live only in the episode `edit/` folders on Ahsan's Mac and were deliberately left out of this folder.

## What's in here

```
instructions/
├── README.md                 this file
├── show-and-hosts.md         hosts, name history, channel, tone
├── naming.md                 naming history and what worked
├── branding/
│   ├── README.md             logo and icon style guide
│   ├── intro-animation.md    how the animated intros are made
│   ├── broken-clocks/        current logo set (PNGs) + build.py + intro scripts + explored options
│   ├── corner-shop/          Corner Shop logo explorations (red-pen direction chosen) + animation scripts
│   └── three-idiots-era/     the original 5 s intro proposal (Three Idiots name)
├── hosts/faces/              reference photos of each host + notes for animating them
├── music/README.md           track library and licensing
├── merch/                    shirt designs + notes
├── video-editing/
│   ├── README.md             summary and standing preferences
│   ├── SKILL.md              full editing playbook (copy of the podcast skill)
│   ├── auto-edit.md          the folder watcher that starts a draft edit automatically
│   └── scripts/              the editing pipeline (build.py, shorts.py, audio tools, checks)
└── publishing/               packaging and upload notes + an example publishing sheet
```

The scripts use paths from Ahsan's Mac (for example `/Applications/Google Chrome.app`, `ep 1/tools/bin/ffmpeg`, `podcast old/`). Adjust them if you run them elsewhere.
