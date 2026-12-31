# Import from YouTube

Status: approved on 2026-12-30. Changed the same day after testing with real videos: ffmpeg is not needed (see Tools).

## Intent

A third way to add a sound, next to **From file** and **From recording**. The user finds a video inside InPerson8 and takes the part
they want, without a converter site in between. Cropping stays in the timeline, which already does it.

## Decided with Joshy

- Drop a pin on the part to sample. InPerson8 downloads 30 seconds before and after it.
- A video of a minute or less is downloaded straight away, with no pin.
- The video itself is not shown.

## Approaches

1. **Pin, and download only that part (picked).** Any length of video, no ads.
2. **Download everything, then crop.** No ffmpeg, but only up to 15 minutes, and the user has to find the moment again.
3. **Record while it plays.** No extra tools, but in real time, and with the ads.

Without the video there is no reason to embed the YouTube site. A search list with a sound-only player replaces it: lighter, no ads,
and no outside page running inside the app.

## How it works

**From YouTube** on the + panel opens a new view, `youtube`, with the usual Back arrow.

1. The first time, it says that it needs two tools (26 MB) and downloads them when the user agrees.
2. The user types a search, or pastes a link to a video. Results show thumbnail, title, channel and length. Live streams are left out.
3. A minute or less: **Add** downloads it, and it becomes a panel on the board.
4. Longer: **Listen** opens the player under the result: play, a bar to move through the video, and **Pin**. Pin downloads the part
   around that moment, adds the sound, and opens it in the timeline with the playhead on the pin.

Near the start or end of a video the part is shorter. The playhead goes where the pin really is, not always at 30 seconds.
Only the user hears the player, on the speakers chosen in the settings. It never goes to the virtual mic.

## Parts

- `src/youtube.js`: gets the tools, searches, finds the address of the audio, downloads a part. It is the only code that starts yt-dlp.
  yt-dlp only finds things. InPerson8 downloads the bytes itself.
- `ui/youtube.js`: the view and the player.
- `main.js`, `preload.js`: the new actions. `board.html`, `style.css`: the button and the view.
- The result goes through the existing `importFile`, `save-sound` and `openEditor`. The library format does not change.

## Tools

Kept in `%APPDATA%\InPerson8\tools`, not in the installer, because yt-dlp has to be replaced often.

| Tool | Why | Source |
| --- | --- | --- |
| `yt-dlp.exe`, 24 MB | finds videos and the address of their audio | yt-dlp/yt-dlp, 2026.12.12 |
| `qjs-windows-x86_64.exe`, 2 MB | runs YouTube's JavaScript, for the thorough way | quickjs-ng/quickjs, v0.19.0 |

Each download is checked against a SHA-256 in the source before it is used.

**No ffmpeg.** Measured on a video of 10:35: yt-dlp with ffmpeg took 47 seconds for one minute of sound, because YouTube slows down that
kind of request. YouTube's M4A files start with a table (`sidx`) that says which bytes hold which seconds. Reading it and asking for
those bytes takes 0.6 seconds, and Electron decodes the result.

**Two ways to look a video up.** The quick way asks as one kind of player that needs no JavaScript: 5 seconds. The thorough way is
yt-dlp's own choice of players, and takes 17 to 21 seconds with qjs. YouTube refused 2 of 12 quick addresses after the first request,
for no visible reason, so a refused address is first replaced by a new quick one. When that is refused too, or the quick way finds
nothing, yt-dlp updates itself, at most once each time InPerson8 runs, and the thorough way follows. If that fails too, the user gets a
message.

## Constraints

- What the user types never becomes an option for yt-dlp: it runs without a shell, links are reduced to a video ID that is checked,
  and `--ignore-config` keeps other settings on the PC out.
- The content security policy opens only for YouTube's thumbnails and audio.
- An app update waits while something downloads. Closing the app stops yt-dlp.
- The README says that updates are all InPerson8 uses the internet for. That has to change, and so do the credits.
- YouTube's terms do not allow downloading without permission. Joshy knows this and is fine with it.

## Not in this version

The YouTube site itself, signing in, playlists, live streams, parts longer than a minute, and adding from YouTube inside the timeline.

## Checks

- First, before the rest is built: search, listen, and download a part with the real tools. Done, all three work.
- `test/youtube.test.js`: links to IDs, the part around a pin (start, middle, end, exactly a minute), and a damaged tool is refused.
- By hand in the app: a short video, a pin in a long one, no internet.

## Left to the builder

Wording, exact layout in the style of the app, progress display, and how many results to show.
