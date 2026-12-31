# The video board

Status: approved on 2026-12-31, with koffi as a new package.

## Intent

A soundboard for the camera. The user plays a video with a click or a shortcut, and the people on the call see it over the user's
webcam picture and hear its sound. It does for the camera what InPerson8 already does for the microphone.

## Decided with Joshy

- It uses OBS Virtual Camera, with OBS closed. InPerson8 makes the picture itself.
- A video plays at 50% of the size of the camera, in the center, unless the user puts it somewhere else.
- It has its own tab, called the **video board**, apart from the soundboard. The shortcuts of the soundboard keep working there.
- Videos come from a camera recording, a file on the PC, or YouTube, in the same way as sounds.
- YouTube search shows the video, not only its sound.
- Videos can be cropped, and the timeline works with videos.
- The sound of a video goes through the virtual mic when there is one. Without one, it still plays.

Everything else below is a proposal. The ones that change what the user notices are listed under **Calls to check**.

## Goals, and what would make it a failure

- Nothing to set up in OBS. It only has to be installed.
- The webcam never turns on by itself.
- The soundboard works as before, and just as fast.
- Picture and sound stay together, also after cuts.

## Approaches

1. **InPerson8 makes the picture and hands it to the OBS camera (picked).** OBS stays closed. It needs one native package, and OBS cannot
   use its own virtual camera at the same time.
2. **InPerson8 controls OBS.** Good for people with scenes and filters in OBS. But OBS has to be open every time, and has to be connected
   once.
3. **OBS captures a window of InPerson8.** The least code, but the user has to build the scene by hand. Dropped.

## What was tested

| Question | Result |
| --- | --- |
| Does the OBS camera (32.1.2) work with OBS closed? | Yes. A 1280 x 720 test picture arrived correctly in Chromium |
| Is putting webcam and video together fast enough? | Yes. 4 ms for each frame, out of the 33 ms there are at 30 frames a second |
| Can a part be cut out of an MP4 with `bytesFor`, as for sound? | Yes, with a local file. The part keeps the times of the whole video |
| Do picture and sound of a recording match? | WebM with VP9: 25 ms apart. MP4: about 105 ms. So recordings are WebM |
| Does the picture of a real YouTube video download? | **Yes**, on 2027-01-01. 720p comes as two files, and a minute takes about a second. The day before, YouTube refused every lookup |
| Does the native package work inside Electron? | Yes, at a steady 30 frames a second from a hidden window. In the installed app: **not tested yet**, so that comes first |

## How it works

### The tabs

**Soundboard** and **Video board** in the bar at the top. InPerson8 opens on the soundboard. Every shortcut works on both tabs and in
other apps, so a shortcut can belong to one sound or one video, not both. **Stop all** and the master volume are for both.

While the window floats on top, the video board does not take the keyboard away from a game either.

### The video board

```
+--------------------------------------------------+
| Soundboard   [Video board]            settings   |
|  +--------------------------+                    |
|  |  your camera             |   Camera  [on]     |
|  |      +----------+        |                    |
|  |      |  video   |        |                    |
|  |      +----------+        |                    |
|  +--------------------------+                    |
|  [clip 1]  [clip 2]  [clip 3]  [ + ]             |
|  Mic on             Master volume     Stop all   |
+--------------------------------------------------+
```

- The picture at the top is what other people see.
- Panels are like those of sounds: name, shortcut, volume, edit, delete. A still of the video takes the place of the waveform.
- Pressing a panel plays the video once, and then it disappears. Pressing it again starts it over. Another video replaces it. Sounds
  can play at the same time.
- An icon on the panel shows the video in the picture, to drag it and to resize it by a corner. A double-click puts it back at 50% in
  the center. Every video remembers its own place.
- 50% is a box half as wide and half as high as the camera. The video fits inside and keeps its shape.

### The camera

- A switch on the video board turns it on. It is off every time InPerson8 starts.
- On: the webcam opens, and the OBS camera gets 1280 x 720 at 30 frames a second. The webcam fills the frame and is not mirrored.
- Off: videos still play, in the app only, with their sound. The picture on the video board is then black behind the video. The call shows
  the standard picture of OBS.
- Without a webcam, the background is black.
- The settings get **Your camera**, and the same kind of help as for the mic: choose **OBS Virtual Camera** in Discord, keep InPerson8
  open. If OBS is not installed, there is a link to get it.
- If OBS uses its virtual camera, InPerson8 says so and leaves the switch off.
- An app update waits while the camera is on.

### Adding videos

- **From file:** videos that Chromium can play, up to 15 minutes and 500 MB. A video without sound is fine. A file without a picture is
  refused with a message. Dropping files works too. On the soundboard, a video file still becomes a sound.
- **From camera:** up to 30 seconds with the microphone from the settings, like recordings of sounds. Without a microphone it is silent. It records the webcam alone, without videos on top.
  The user sees the picture while recording. If the camera switch is off, the webcam closes again afterwards.
- **From YouTube:** the same search. The player shows the picture, on both tabs. Pin and Add work as they do now. From the soundboard
  they add a sound, from the video board a video, at up to 720p.

### The timeline

- The same timeline, with the picture at the playhead above it. For a sound nothing changes.
- A cut, trim or move changes picture and sound together. The edges of the picture can be cut off too: see **Crop** at the end.
- Where clips with a picture overlap, the highest lane is shown. Where there is none, only the camera is shown.
- Audio files can be added to a video, for example music in a second lane.
- Volume and pitch work on the clips of a video too. Pitch keeps the length of a clip, so the picture stays in step.
- **Save as new** makes a new video in the same place, without a shortcut.

## Parts

- `src/camera.js`: hands frames to the OBS camera. It is the only code that touches the native package.
- `ui/camera.js`: opens the webcam, puts the video on top, makes the frames.
- `ui/videos.js`: the video board. The code for panels in `board.js` is shared, not copied.
- `ui/timeline.js`: a new rule, which picture belongs to a moment. No other rules change.
- `src/library.js`: a list `videos` next to `sounds`. A video is a sound with a `place`. Its clips can have a `picture`: the file, and how
  far its times are from those of the sound. Both files count as used when unused ones are cleared.
- `src/youtube.js`: the address of the picture, and cutting it like the sound.

**Playing.** The sound of a video is prepared like that of any sound and goes through the existing mixer. The picture follows the clock of
the sound. Two video elements take turns, so that the next clip is ready before its cut. Nothing is converted again when an edit is saved.

**Files.** Videos are too big to pass through memory every time. Imports are copied on disk, and the window reads them through a protocol of
the app that only serves files of the library.

**The OBS camera** reads frames from shared memory named `OBSVirtualCamVideo`: a header, then three frames in NV12. This is how OBS works
inside, not a promise, so an update of OBS could break it. All of it stays in `src/camera.js`.

**The native package** is koffi 3.6.0 (MIT, 3.5 MB), because Electron cannot write to shared memory. If it does not work in the
installed app, a small helper program takes its place.

## Order

Each step works on its own and can be released. The pitch knob ([its design](2026-12-31-clip-pitch-design.md)) is being built at the same time
and changes the same files, so this starts once that is committed.

1. The camera and the video board, with files. It starts with proof that the native package works in the installed app.
2. ~~Recording from the camera.~~ Joshy dropped this on 2027-01-01.
3. The timeline with a picture.
4. YouTube with a picture. It starts with a test on real videos, once YouTube answers again.

## Calls to check

1. The camera is off at every start.
2. A new video replaces the one that plays.
3. A video plays once and disappears, unless its loop is on. Then it plays until it is pressed again. (Joshy asked for this during step 1.)
4. Each video remembers its own place and size.
5. Camera recordings are up to 30 seconds, files up to 15 minutes.
6. The picture is 1280 x 720 at 30 frames a second.

## Added during step 1

- **Green screens.** Joshy asked for this. A video with the green of a screen along its edges loses that background when it is added, with a
  message to undo it. A button in its timeline turns it off and on. Other green edges, such as grass, get the button only.
- **The files of videos are in `videos/`**, not in `sounds/`: version 1.3.1 deletes every file in `sounds/` that no sound uses.
- **A chosen webcam that is not connected** is never replaced by another one. The switch says so and stays off.

## Added during steps 3 and 4

- **YouTube slows down for large requests**, from about 10 MB: 19 MB took 39 seconds. So the download and the player ask for pieces of 8 MB.
- **Video files can be added to a video** in the timeline, not only audio files.
- **Recording from the camera** is dropped. Joshy did not want it any more.
- **Fewer buttons on a panel.** Joshy asked for this. Removing the background moved to the timeline, which shows the result. There is one trash
  for both boards, next to the master volume: drag a panel into it, or press it and then the panels that have to go. Dragging also changes
  the order. In return, videos got a mute button. It silences the video for everyone, and its picture goes on.
- **Crop.** Joshy asked for this, to get rid of black bars. A button in the timeline of a video puts a frame around what is kept. When the
  picture has black bars, the frame starts without them. What is left fits in the same box in the camera, so it gets bigger. The crop is
  stored with each clip, and for now it is the same for all clips of one file.

## Not in this version

Several videos at once, blue screens and picking the color of a background, effects and transitions, small pictures inside the clips on
the timeline, and signing in to YouTube.

## Checks

- Automatic: the library (videos, places, both files kept, one shortcut for one thing), where a video goes in the frame, which picture
  belongs to a moment, the conversion to NV12, and cutting a picture file.
- By hand: a call in Discord with the board minimized and behind a game; the camera off and on during the call; OBS already using its
  camera; no OBS; no webcam; a vertical video; a silent video; an edit with many cuts, looking at whether the picture keeps up.
- The README: the video board, the settings, the credits, and what InPerson8 uses the internet for.

## Left to the builder

Wording, exact layout in the style of the app, the look of the tabs and the switch, and how a silent video is stored.
