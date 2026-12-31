# Video Board, Step 1: Camera and Files

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Play a video file over the webcam picture with a click or a shortcut, and send that picture to the OBS camera.

**Architecture:** The window draws webcam and video on a canvas 30 times a second and sends each frame as NV12 to the main process.
`src/camera.js` writes it into the shared memory that the OBS camera reads. A video is a sound with a `place`, so panels, shortcuts,
volume, renaming and undo work without new code. Its sound goes through the existing mixer, and the picture follows that.

**Tech Stack:** Electron, koffi 3.6.0 (new), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-31-video-board-design.md`, step 1 of its Order. Steps 2 to 4 get their own plans.

**Before starting:** the pitch work is committed on `main`. Then work on a new branch `video-board`, in its own worktree.

## Global Constraints

- The picture is 1280 x 720 at 30 frames a second. The webcam fills it and is not mirrored.
- A new video has `place: { x: 0.5, y: 0.5, size: 0.5 }`: its center, and the box it fits in, as parts of the frame.
- Files: up to 15 minutes and 500 MB.
- The camera is off at every start. Only the switch opens the webcam.
- One video at a time. It plays once. Sounds can play with it.
- One shortcut belongs to one sound or one video.
- `src/camera.js` is the only file that uses koffi.
- Nothing changes on the soundboard, apart from the tabs.

## Review Focus

- A second video is pressed while the first is still loading: only the second one plays (task 4).
- Discord already uses the webcam: a message that says so, and the switch stays off (task 5).
- The sound of a file is shorter than its picture: the picture still plays to its end (task 3).
- Pressing a long video many times quickly: the app does not crash on reads that were cut off (task 4).
- A frame of the wrong size, or one that arrives after the camera went off: ignored, never written (task 1).

## Known from tests on 2026-12-31

- koffi works in Electron 45 without its install script, which npm blocks. Pointers as `intptr_t` allow adding to them.
- After the camera goes off, the shared memory is free again within 0.1 seconds, also while an app watches the OBS camera.
- `net.fetch` of a `file:` address cannot seek in a `<video>`. An answer with status 206 and `Content-Range` can.
- Reading pixels back needs `corsEnabled` on the protocol, `Access-Control-Allow-Origin: *` in the answer, and `crossOrigin = 'anonymous'`
  on the element.

---

### Task 1: Frames to the OBS camera

**Files:** create `src/camera.js`, `test/camera.test.js`; modify `package.json`.

**Produces:**
- `layout(width, height, fps) -> { header: Buffer, at: [number, number, number], size: number }`
- `createObsCamera({ name = 'OBSVirtualCamVideo', width = 1280, height = 720, fps = 30 } = {}) -> { start(), frame(bytes), stop(), on() }`

The memory: an 80-byte header, then three slots, each beginning at a multiple of 32: 8 bytes with the time in nanoseconds, 24 empty bytes,
then the frame. Header, little-endian: 0 write index, 4 read index, 8 state (1 starting, 2 ready, 3 stopping), 12/16/20 where the slots
begin, 24 type (0), 28 width, 32 height, 40 time between frames in units of 100 ns (64 bit). Frame `n`, counted from 1, goes into slot `n % 3`:
write index, time, frame, read index, state 2, in that order.

- [ ] `npm install koffi@3.6.0 --save-exact`. It goes under `dependencies`.
- [ ] Write the tests. Each uses its own `name`, such as `InPerson8Test1`, so that they never touch the real camera.

```js
const { header, at, size } = layout(1280, 720, 30);
assert.deepEqual(at, [96, 1382528, 2764960]);
assert.equal(size, 4147392);
assert.deepEqual([8, 12, 16, 20, 24, 28, 32].map((byte) => header.readUInt32LE(byte)), [1, ...at, 0, 1280, 720]);
assert.equal(header.readBigUInt64LE(40), 333333n);
```

  - `a frame lands in its slot`: a camera of 4 x 2, `frame(new Uint8Array(12).fill(7))`. The test opens the memory with koffi and finds twelve
    sevens at `at[1] + 32`, read index 1 and state 2.
  - `what is no frame is ignored`: 11 bytes, 13 bytes, `'text'`, and a frame before `start()` and after `stop()`. The write index stays 0, and nothing throws.
  - `only one program can have the camera`: while the first is on, `start()` of a second with the same name throws
    `OBS is using its virtual camera. Stop it in OBS and try again`. After `stop()` of the first it works.
  - `start()` and `stop()` twice in a row do nothing the second time. `on()` tells which it is.
- [ ] `node --test test/camera.test.js` fails: no such module.
- [ ] Implement. koffi is loaded in the first `start()`, so that a problem with it cannot stop the app from starting. Functions from
      `kernel32.dll`: `OpenFileMappingW`, `CreateFileMappingW`, `MapViewOfFile`, `RtlMoveMemory`, `UnmapViewOfFile`, `CloseHandle`.
- [ ] `node --test test/camera.test.js` passes.
- [ ] Proof in the installed form: temporarily let `main.js` send grey frames when started with `--test-camera`. Run
      `npx electron-builder --win dir --publish never` and start `dist/win-unpacked/InPerson8.exe --test-camera --user-data-dir=<a temporary folder>`.
      The OBS camera shows grey, read back from a second Electron window. Then take the test code out. **If this fails, stop and tell Joshy**: the
      design then calls for a helper program instead.
- [ ] Commit: `feat: send frames to the OBS camera`

### Task 2: Videos in the library

**Files:** create `src/serve.js`, `test/serve.test.js`; modify `src/library.js`, `src/main.js`, `src/preload.js`, `test/library.test.js`.

**Produces:**
- `library.json` gets `videos: []` and the setting `camera` (a device or null, like `mic`).
- A video is a sound with `place: { x, y, size }`: x and y from 0 to 1, size from 0.1 to 1. Its clips can have
  `picture: { file, shift }`, where a moment in the picture is the moment in `file` plus `shift` seconds (-1e5 to 1e5).
- `saveSound(sound, at)` puts it in `videos` when it has a `place`, else in `sounds`. `removeSound(id)` looks in both.
- `createLibrary({ dir, most = 500e6 })`, where `most` is the largest file in bytes that `copy` takes
- `library.copy(path, type) -> name` and `library.pathOf(name) -> path`
- `partOf(range, size) -> { from, to } | null` (null: nothing there) and `serve(path, range) -> Response`
- Actions `copy`. `app.pathOf(file)` in the preload, from `webUtils.getPathForFile`. Addresses `library://files/<name>`.

- [ ] Write the tests.
  - `a video is kept apart from the sounds`: after a restart, `videos` has it with `place` and `picture`, and `sounds` is empty.
  - `both files of a video survive a restart`, and go at the next start after `removeSound`.
  - `one shortcut plays one sound or one video`: the same keys on a sound and a video throw `F6 is already used by Horn`.
  - Refused: `place` with x 1.1, size 0.05 or without y; `picture.file` `../a.mp4`; `picture.shift` NaN.
  - `copy` brings the same bytes, and refuses a folder, a type of 6 letters, and a file over the limit, with `createLibrary({ dir, most: 2 })` and three bytes.
  - `partOf`: `[null, 10] -> 0-9`, `['bytes=0-', 10] -> 0-9`, `['bytes=5-7', 10] -> 5-7`, `['bytes=5-99', 10] -> 5-9`, `['bytes=10-', 10] -> null`.
  - `serve`: status 200 without a range, 206 with `Content-Range: bytes 5-7/10` and three bytes, 416 past the end, 404 without a file.
- [ ] `npm test`: the new ones fail.
- [ ] Implement. In `main.js`: `protocol.registerSchemesAsPrivileged` with `standard`, `stream` and `corsEnabled` before the app is ready,
      `protocol.handle('library', ...)` through `library.pathOf`, and `registerShortcuts` for both lists. In `board.html`: `media-src` gets `library:`.
- [ ] `npm test` passes, and `npm start` opens the old library with all its sounds.
- [ ] Commit: `feat: videos in the library`

### Task 3: Places, frames and video files

**Files:** create `ui/picture.js`, `test/picture.test.js`, `test/files.test.js`; modify `ui/files.js`, `ui/devices.js`, `test/devices.test.js`, `ui/board.html`.

**Produces:**
- `FRAME = { width: 1280, height: 720 }`, `CENTER = { x: 0.5, y: 0.5, size: 0.5 }`
- `boxOf(place, video) -> { x, y, width, height }`: where a video of `{ width, height }` goes in the frame
- `coverOf(source) -> { x, y, width, height }`: the part of the webcam picture that fills the frame
- `moved(place, right, down) -> place` and `resized(place, times) -> place`, kept within the limits
- `toNV12(pixels, width, height, out)`: from RGBA into `out`
- `wavOf(channels, rate) -> Uint8Array`: 16 bit
- `importVideo(file) -> Promise<{ name, clip, silent }>`
- `pickDevices` also returns `cameras`, `camera` and `obs` (the OBS camera, or null)

- [ ] Write the tests.

```js
assert.deepEqual(boxOf(CENTER, { width: 1920, height: 1080 }), { x: 320, y: 180, width: 640, height: 360 });
assert.deepEqual(boxOf(CENTER, { width: 1080, height: 1920 }), { x: 538.75, y: 180, width: 202.5, height: 360 });
assert.deepEqual(coverOf({ width: 640, height: 480 }), { x: 0, y: 60, width: 640, height: 360 });
assert.deepEqual(moved(CENTER, 0.9, -0.1), { x: 1, y: 0.4, size: 0.5 });
assert.equal(resized(CENTER, 5).size, 1);
assert.equal(resized(CENTER, 0.01).size, 0.1);
```

  - `toNV12` of 2 x 2 pixels: white `[235, 235, 235, 235, 128, 128]`, black `[16, 16, 16, 16, 128, 128]`, red (192, 0, 0) `[66, 66, 66, 66, 100, 212]`.
  - `wavOf([[1, -1, 0], [2, -2, 0]], 48000)`: 56 bytes, `RIFF` and `WAVE`, two channels, rate 48000, and samples that stay within 16 bits: 32767, 32767, -32768, -32768, 0, 0.
  - `pickDevices`: `OBS Virtual Camera` is `obs` and never in `cameras`. The saved webcam wins over the first one. `{ id: '' }` means no webcam.
- [ ] `npm test`: the new ones fail.
- [ ] Implement. `importVideo` stores the sound as a WAV and copies the original for the picture, so every clip has a sound file as before:
  1. Over 500 MB: `<name> is larger than 500 MB`. Over 15 minutes: the message that sounds have.
  2. No picture in a `<video>` element: `<name> has no picture that InPerson8 can play`.
  3. The sound is decoded as now. If that fails, it is silence at 8000 Hz in one channel, and `silent` is true.
  4. The WAV is as long as the longer of sound and picture.
  5. `clip` is `wholeFile` of the WAV, with `picture: { file, shift: 0 }`.
- [ ] `npm test` passes.
- [ ] Commit: `feat: read video files and make camera frames`

### Task 4: The video board

**Files:** create `ui/camera.js`, `ui/videos.js`; modify `ui/board.html`, `ui/board.js`, `ui/style.css`.

**Consumes:** everything from task 3, `createPanel`, `mixer`, `press`, `showProblem`.

**Produces:**
- `createCamera({ canvas }) -> { show(element, place), clear() }`: draws 30 times a second with `setInterval` while there is something to draw, black behind it
- `addVideos(files)`, `playVideo(id)`, `showStage()`
- `tab`: `'board'` (at the start) or `'videos'`, which is where **Back** goes. `soundOf(id)` finds videos too.

- [ ] Two tabs in the bar, **Soundboard** and **Video board**, on the boards only. `view` gets the value `videos`. Check every place that compares
      `view` with `'board'`: `tellKeyboard` must treat both boards the same, or the video board takes the keyboard from a game.
- [ ] `showPanels` for both lists with the same `createPanel`. A panel of a video draws a still in place of the bars, with a line for how far it is.
      **Edit** is hidden on videos until step 3 of the design. Undo after **Delete** puts it back in its own list.
- [ ] The **+** panel opens the files. Dropped files go to the board that is open. A silent file says: `<name> has no sound that InPerson8 can read, so it plays without`.
- [ ] `playVideo(id)`: a muted `<video>` with `library://files/<picture.file>` seeks to its start. Then picture and sound start together, or the sound
      alone after 500 ms. Every frame compares the picture with `mixer.progress`, and seeks when they are more than 0.1 seconds apart. When the sound
      stops for any reason, the picture goes. A number for each press makes a slow one give up when a newer one came.
- [ ] The place: an icon on the panel puts its still on the stage in a frame that can be dragged and resized by a corner. A double-click brings
      `CENTER` back. The arrow keys move it, and + and - resize it. It is an element above the canvas, so the call never sees it. Saved when let go.
- [ ] `npm test` passes. Then in the app, with `npx electron . --user-data-dir=<a temporary folder>`, driven by a script that reads the page:
  - Add an MP4, a WebM, a silent and a vertical video. Each has a still, and the default box on the stage.
  - An MP3 on the video board gives the message about the picture. An MP4 on the soundboard still becomes a sound.
  - Press two videos 20 ms apart: only the second is on the stage.
  - Press a video of 10 minutes 50 times within 5 seconds: no error in the main process, and it plays.
  - A video that flashes and beeps every second: picture and sound within 0.1 seconds after 20 seconds.
  - A shortcut of a sound works while the video board is open, and the other way around.
- [ ] Commit: `feat: the video board`

### Task 5: The camera

**Files:** modify `ui/camera.js`, `ui/videos.js`, `ui/board.js`, `ui/board.html`, `ui/style.css`, `src/main.js`, `src/preload.js`.

**Consumes:** `createObsCamera` from task 1, `toNV12`, `coverOf`, `devices.camera`, `devices.obs`.

**Produces:**
- Actions `camera-on` and `camera-off`, and the signal `camera-frame` with the bytes
- `createCamera(...)` also has `open(deviceId | null)`, `close()` and `onFrame`

- [ ] The switch **Camera** on the video board. On: open the webcam at 1280 x 720, then `camera-on`, then send every frame. If anything fails, the
      webcam closes again and the switch stays off. Off: the webcam closes at once.
- [ ] The messages:
  - Without `devices.obs`: `InPerson8 needs the virtual camera of OBS. Get it in the settings`
  - `NotReadableError`: `Another app is using your webcam. Choose OBS Virtual Camera in that app, then try again`
  - The webcam is unplugged while on: black behind the videos, and `Your webcam is gone`
- [ ] Without a webcam, the camera still goes on, with black behind the videos.
- [ ] `tellBusy` includes the camera, so that an update waits. `will-quit` calls `stop()`.
- [ ] Settings, in a new part **So other people see it**: **Your camera**, with **None**. The help says to choose **OBS Virtual Camera** in Discord, to turn
      on the camera on the video board, and to keep InPerson8 open. Without OBS there is a **Get OBS** button to `https://obsproject.com/`, through `PAGES`.
- [ ] In the app, with the OBS camera read back in a second Electron window:
  - A video at 50% in the center: pixels of the video inside 320,180 to 960,540, and of the webcam outside. Put elsewhere, it moves.
  - The board minimized: still 28 or more frames a second.
  - Off and on again while the other window watches. A second program that holds the memory gives the message about OBS.
  - The webcam is closed at the start, and after off. Its light shows it.
- [ ] Commit: `feat: videos over your webcam in calls`

### Task 6: README and a real call

**Files:** modify `README.md`.

- [ ] A part **Let other people see it** after the one for the mic, and **The video board** after the board. Credits: koffi (MIT), and that OBS is a
      separate program that has to be installed.
- [ ] `npm test`, `npm run dist`, and the installed app starts with the old library.
- [ ] With Joshy, in a Discord call: a video plays over the webcam and is heard; the board behind a game; the camera off and on during the call;
      OBS open with its own virtual camera on.
- [ ] Commit: `docs: the video board`
