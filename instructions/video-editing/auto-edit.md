# Podcast auto-edit (download → draft 1)

It finds a new recording in either of two places:

- **Your usual layout (Ep 3 on):** saved straight into `~/Documents/Podcast Full/ep N/`, usually in the dated folder the studio makes (`ep 4/ep 4 (2026-12-20)/`), with plain names: `markers.json`, `Ahsan - Mic (cleaned).wav`, `Ahsan - Camera.webm`, `Everyone - Episode video.webm`. Nothing is moved; the edit happens in that `ep N` folder. An episode that already has an `edit/` folder (you or a Claude session started on it) is left alone.
- **The old layout:** `Episode N - …` files in `~/Downloads`, moved into `ep N` as described below.

It waits until Chrome's `.crswap` / `.crdownload` files are gone and the sizes stop changing. The scan runs every 15 minutes, so a run can start up to ~15 minutes after the download finishes.

For the old Downloads layout, when a full episode set finishes downloading into `~/Downloads`, this:

1. notices it: `ep N - markers.json`, an `Everyone - Episode video`, and a `Mic (cleaned)` wav plus a `Camera` video for every person, at least 2 people, with no part numbers missing. It waits until there are no `.crdownload`/`.download`/`.part` files and the file sizes have stopped changing.
2. moves the set into `~/Documents/Podcast Full/ep N` and links `tools/` to `ep 1/tools`, the same way `ep 2` is set up. It never overwrites anything: if `ep N` already has recordings, it skips and sends a notification.
3. starts a background Claude run of the podcast skill, which makes draft 1: sync, transcripts, `edl.json`, the render, Shorts, and draft title, description and thumbnail. It writes `AUTOEDIT_NOTES.md` (the choices you should check) and `AUTOEDIT_SUMMARY.md`.
4. sends a notification when it starts, when it finishes, and if it fails. The log is `ep N/autoedit.log`, and the full Claude transcript is `ep N/.autoedit/claude-stream.jsonl`.

After that, open a normal Claude session on the episode folder and give your notes.

**Nothing is ever uploaded or published.** Commands in the background run have no network access (sandbox), `youtube_upload.py` and the YouTube credential files are blocked, and only the episode folder is writable. The raw recordings are write-protected. Publishing stays manual, in a normal session, with your OK.

## One-time setup

Background runs need their own Claude sign-in, because the desktop app's sign-in isn't available to them. In Terminal:

```bash
"$HOME/Library/Application Support/PodcastAutoEdit/bin/claude" setup-token
```

Copy the token it prints, then store it in your Keychain. This command asks you to paste it:

```bash
security add-generic-password -U -a "$USER" -s podcast-autoedit-claude-token -w
```

The first time it runs, macOS may ask whether **Podcast Auto-Edit** can access your Downloads and Documents folders: click Allow. If you miss it, go to System Settings → Privacy & Security → Files and Folders → Podcast Auto-Edit.

## Turn it on

```bash
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.ahsan.podcast-autoedit.plist
```

## Turn it off

```bash
launchctl bootout gui/$(id -u)/com.ahsan.podcast-autoedit
```

Is it on? `launchctl print gui/$(id -u)/com.ahsan.podcast-autoedit | head -5` prints details if it is, and an error if it isn't.

## Other things you can do

- Scan right now: `/usr/bin/python3 "$HOME/Library/Application Support/PodcastAutoEdit/autoedit.py" watch`
- Rerun an episode. It runs only once per episode; `ep N/.autoedit/started` marks that it already ran. To run it again: `AUTOEDIT_FORCE=1 /usr/bin/python3 "$HOME/Library/Application Support/PodcastAutoEdit/autoedit.py" run "$HOME/Documents/Podcast Full/ep N"`
- Stop a run that's in progress: `pkill -f "autoedit.py run"`, then `pkill -f "claude -p"`.
- Settings are in `~/Library/Application Support/PodcastAutoEdit/config.json`:
  - `watch_dirs`: if you also add a folder here, add it to `WatchPaths` in the plist too, then turn the agent off and on again.
  - `stable_secs`
  - `model`
  - `dry_run`: when true, it moves the files but doesn't start Claude.
- The watcher's log is `~/Library/Application Support/PodcastAutoEdit/state/watcher.log`.

## Files

- `~/Library/LaunchAgents/com.ahsan.podcast-autoedit.plist`: watches `~/Downloads`, with a rescan every 15 min and one at login.
- `~/Library/Application Support/PodcastAutoEdit/`:
  - `autoedit.py`: the watcher and runner.
  - `prompt.md`: the instructions for the background run.
  - `Podcast Auto-Edit.app`: a small wrapper so macOS asks for folder access under a clear name.
  - `bin/claude`: runs the newest Claude Code binary that ships with the desktop app.
- Each run's permission and sandbox settings are written to `ep N/.autoedit/settings.json`.
