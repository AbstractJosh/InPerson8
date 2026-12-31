# Video board, steps 3 and 4: the timeline and YouTube

**Goal:** Videos from YouTube on the video board, and videos in the timeline, both with their picture.
**Spec:** [the design](../specs/2026-12-31-video-board-design.md), **The timeline** and **From YouTube**. Joshy asked for both on 2027-01-01,
before recording from the camera (step 2), which comes last now.

## Known from tests on 2027-01-01

- YouTube answers again. The quick lookup (4 s) gives a 720p picture (`avc1`, MP4) and the sound (M4A) as two files, and no file with both.
- One minute of picture is about 8 MB and takes 0.7 s. `bytesFor` reads its table like that of the sound.
- `-J` with `picture+sound` works without ffmpeg on the PC.

## Decisions

- **A shot** is a part of the timeline that shows one picture without a break: `{ file, at, from, to }`, with `at` the time in the file.
  `shotsOf(clips)` in `ui/timeline.js` makes them. The top lane wins. A cut that takes nothing away does not begin a new shot.
- **A reel** (`ui/reel.js`) shows shots in step with a clock: `load(clips)`, `at(time, { playing, loop }) -> { film, file } | null`, `stop()`.
  Two films take turns: the other one waits at the start of the next shot, or of the first one in a loop. The video board has one reel, the
  timeline has its own.
- `camera.show(look)`: `look()` brings `{ element, place, backdrop }` for every frame, because the element changes at a cut.
- The green of a background is known per file (`panel.backdrops`), because one video can have clips of several files.
- `youtube.part(id, pin, withPicture)` also brings `picture` and `shift`. The picture covers all of the sound that was downloaded, so that a
  clip can be made longer in the timeline and still has its picture. The main process stores the picture: it does not pass through the window.
- `youtube.listen(id, attempt)` brings `{ sound, picture }`. The player shows the picture on both tabs. Its clock is the sound.
- What the search adds follows `tab`. The rows say **Listen** on the soundboard and **Watch** on the video board.
- The timeline of a video also takes video files, with their picture. For a sound nothing changes.

## Tasks

- [x] **1. The part with its picture** (`src/youtube.js`, `src/main.js`; `test/youtube.test.js`): the format, both addresses only from
      googlevideo, a video without a picture still works for sounds, `end` in `bytesFor`, the picture covers the sound.
- [x] **2. The search** (`ui/youtube.js`, `ui/board.html`, `ui/style.css`, `ui/videos.js`, `ui/files.js`): the picture in the player, **From
      file** and **From YouTube** in the plus panel of the video board, Add and Pin make videos there.
- [x] **3. Shots and the reel** (`ui/timeline.js`, `ui/reel.js`, `ui/videos.js`, `ui/camera.js`, `ui/board.js`; `test/timeline.test.js`).
- [x] **4. The timeline of a video** (`ui/editor.js`, `ui/board.html`, `ui/style.css`): the picture above it, scrubbing, saving in the right
      list, back to the right board.
- [x] **5. In the app**, silently and on the second screen: a real video from YouTube watched, added and pinned; picture and sound within 0.1 s
      in a real video with flashes and beeps; an edit with many cuts; loops of an edit; green screens in a video of two files; the soundboard
      as before.
- [ ] **6. README, one independent review, fixes.**

## Review Focus

- A cut to another file, or back in the same file: the picture never shows a wrong frame, or the webcam for a moment.
- A video whose edit has only sound left, or a gap in the picture.
- YouTube refuses the picture and not the sound, or the other way around.
- The user leaves the search, or closes the timeline, while something is still on its way.
- An old `library.json`, and a video that was added before this.
