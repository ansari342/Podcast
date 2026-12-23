# Packaging and publishing

Full detail is in [../video-editing/SKILL.md](../video-editing/SKILL.md) §5 (end) and §6. Summary:

## Before anything goes public

- Get Ahsan's approval on the **title, description and thumbnail** first.
- When he wants to see videos on the channel first, upload them **private with no publish time**. Private videos don't show on the channel page, even to him, so send the YouTube Studio link: Content → Shorts, `https://studio.youtube.com/channel/UC4JIa_Mh-DA9c40EBcfDNnQ/videos/short` (episodes are under Videos).
- Confirm before every final Publish/Schedule click, before deleting any video, and before downloads or account changes.

## Episode package

- **Title:** short, curiosity-driven, matches the thumbnail.
- **Description:** hook, a teaser of the games, a comment prompt, subscribe line, chapters, hashtags. Example: [example-ep1-publishing-details.md](example-ep1-publishing-details.md).
- **Chapters:** from the final render's `plan.json`, re-read after every re-cut. First chapter 0:00, each at least 10 s.
- **Thumbnail:** two lines of Arial Black text at top left (one yellow, one white, black stroke), the main face large on the right fading into a dark left side, the other host as a tilted white-bordered photo at bottom left. Pick expressive frames from a contact sheet of laughs.
- **Podcast audio:** −16 LUFS. Cut moments that only work visually. Spotify video copy needs consistent BT.709 colour tags.

## Shorts schedule

One Short a day leading up to the episode (the strongest tease on release morning), and one after. Publish only the strong ones from the virality ranking.

## Release time

Reason it out (holidays, audience time zones in the UK, US and Pakistan, consistency), recommend one, and let Ahsan choose.

## Platforms

- **YouTube** ("Broken Clocks", `@thebrokenclocks`): uploads and scheduling through `youtube_upload.py` (YouTube Data API). Credentials exist only on Ahsan's Mac (`ep 2/edit/`), never in chat or git. Test one upload, confirm it shows "Scheduled", then do the rest. YouTube allows about **10 uploads per rolling 24 hours**; plan batches around that. Don't replace public videos unless asked.
- **Spotify for Creators** (show "Three idiots"): no API. Ahsan drags the file in; an agent can fill in the title and description in the browser and schedule it to match YouTube.
