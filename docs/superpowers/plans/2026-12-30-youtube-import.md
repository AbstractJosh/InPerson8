# YouTube Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Find a video on YouTube inside InPerson8 and add its sound, or the minute around a pin.

**Architecture:** `src/youtube.js` in the main process owns yt-dlp and every download. `ui/youtube.js` is a new view that talks to it
over the existing `app.run` bridge. The result goes through `importFile`, `save-sound` and `openEditor`, which already exist.

**Tech Stack:** Electron, Node's `fetch` and `child_process`, yt-dlp, quickjs-ng. No new npm packages.

**Spec:** `docs/superpowers/specs/2026-12-30-youtube-import-design.md`

## Global Constraints

- 30 seconds before and after the pin. A video of 60 seconds or less is added whole, without a pin.
- Tools live in `%APPDATA%\InPerson8\tools` and are checked against a SHA-256 in the source.
- yt-dlp runs without a shell, with `--ignore-config`, and what the user typed only ever follows `--`.
- The page may load only `https://i.ytimg.com` images and `https://*.googlevideo.com` media.
- Only the user hears the player. An app update waits while something downloads.

## Review Focus

- A part of a three-hour video says it is three hours long: it must not hit the 15-minute limit.
- A pin in the first or last 30 seconds: a shorter part, and the playhead still on the pin.
- An address that has expired or is refused (403): looked up again, once.
- A search that finishes after a newer one: ignored.
- No internet, a private video, a link to a channel: a message that says so, and the view still works.

## Task 1: Downloader

**Files:** create `src/youtube.js`, `test/youtube.test.js`; modify `src/main.js`, `src/preload.js`.

**Produces:**
- `videoIn(text) -> id | null`, throws for a YouTube link that is not a video
- `around(pin, seconds) -> { from, to }`, with `to: Infinity` for a whole video
- `bytesFor(head, from, to) -> { init, first, last, start }`, from the `sidx` table
- `createYoutube({ dir, tools, run, fetch }) -> { ready(), getTools(onPercent), search(text), listen(id, attempt), part(id, pin), stop() }`
- `search -> [{ id, title, channel, seconds }]`, `listen -> url`, `part -> { bytes, in, out, pin }` with `pin` on the timeline
- actions `youtube-ready`, `youtube-tools`, `youtube-search`, `youtube-listen`, `youtube-part`; event `youtube-tools` with the percentage

- [x] Write `test/youtube.test.js` for all of the above, with a made-up `sidx` and stand-ins for yt-dlp and the network. It fails.
- [x] Implement. `npm test` passes.

## Task 2: The view

**Files:** create `ui/youtube.js`; modify `ui/board.html`, `ui/board.js`, `ui/files.js`, `ui/style.css`.

**Consumes:** the actions of task 1, and `el`, `clock`, `seek`, `openEditor`, `go`, `showProblem`, `showToast`, `tellBusy`.
**Produces:** `openYoutube()`, `hush()` (stops the player), `fetching` (how many downloads run, for `tellBusy`), `preview` (its `Audio`).

- [x] `importFile(file, minutes = minutesIn(file))`, so that a part can say how long it is.
- [x] The view: getting the tools, search, results with **Add** or **Listen**, and the player with **Pin**.
- [x] `npm test` passes, and the app starts without console errors.

## Task 3: README

- [x] **From YouTube** under The board, what the internet is used for, where the tools are, credits.

## Task 4: In the running app

- [x] With a separate `userData`: get the tools, search, add a short video, pin in a long one, pin at the start, a bad link, no internet.
- [x] Compare a part with the same seconds of the whole file: the sound starts where it should.
