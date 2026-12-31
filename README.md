<img src="assets/icon.png" alt="" width="96">

# InPerson8

A small soundboard that stays on top of your other windows. Play a sound with a click or a shortcut: you hear it, and so do the
people on your call or in your game. Videos work the same way, over the picture of your webcam.

It runs on 64-bit Windows 10 and 11. [Download the newest version](https://github.com/AbstractJosh/InPerson8/releases/latest) and run
the installer. It is not signed, so Windows may show a warning.

![The board: panels with a waveform, a shortcut and a volume knob each](docs/board.png)

## Let other people hear it

Windows does not let an app put sound into your real microphone. InPerson8 mixes your voice and your sounds, and sends both to a
**virtual mic** that your other apps use instead.

1. Install a virtual mic. [VB-CABLE](https://vb-audio.com/Cable/) is free to download. If you have Steam, you may already have
   one: **Steam Streaming Microphone**, which Windows may have turned off.
2. Open the settings in InPerson8. It finds the virtual mic, and says so if you still have to change something in Windows. The Steam mic
   needs the same format under output and under input, or people hear you slowed down.
3. In Discord or your game, choose that virtual mic as your microphone, for example **CABLE Output**.
4. Turn off noise suppression there, or it may remove your sounds.

Keep InPerson8 open while you talk. Your voice goes through it. It only opens your microphone when there is a virtual mic to send it to,
and while you record.

## Let other people see it

Videos from the video board can play over your webcam, in the camera that other people see. For that, InPerson8 uses the virtual camera of
[OBS](https://obsproject.com/).

1. Install OBS, which is free. It does not have to be open. If you do use it, leave its own virtual camera off.
2. In Discord or your browser, choose **OBS Virtual Camera** as your camera.
3. In InPerson8, turn on **Camera** at the bottom of the window. It is off every time InPerson8 starts, and your webcam is closed while it
   is off. You can choose another webcam, or none, in the settings.

Keep InPerson8 open during the call. It can be minimized. If it says that another app is using your webcam, choose OBS Virtual Camera in
that app first.

## The board

- **Add a sound** with the **+** panel. **From file** takes MP3, WAV, OGG, Opus, FLAC, M4A, and the sound of MP4 and WebM videos, up to
  15 minutes each. InPerson8 keeps its own copy. You can also drop files on the window.
- **From recording** records up to 30 seconds from your microphone. The recording becomes a sound like any other.
- **From YouTube** searches YouTube, or takes a link to a video. Press **Listen** to see and hear a video first (on the video board,
  **Watch**). Only you hear it, as loud as it will be on the board. A video of up to a minute has an **Add** button, which adds all of it.
  In a longer one, find the part you want and press **Pin**: InPerson8 adds the 30 seconds before and after it and opens them in the
  timeline. The first time, InPerson8 downloads the two programs it needs for this, 26 MB. YouTube's terms do not allow downloading without
  permission, so use it for videos that you may use.
- **Volume:** drag a knob up or down, scroll on it, or double-click to put it back. The knob at the bottom is the master volume. It
  does not change your voice.
- **Click a name** to rename the sound.
- **Drag a panel** to put it somewhere else on the board.
- **The trash** is next to the master volume. Drag a panel into it to delete it. Or click the trash, click everything that has to go, and
  click the trash again. **Undo** brings back what you deleted.
- **The icons on a panel** set its shortcut and open it in the timeline. Press the shortcut icon twice for no shortcut.
  Shortcuts work in every app. A key on its own, such as F6, stops working elsewhere while InPerson8 is open.
- **The pin** keeps the board on top. While it is on, clicking the board does not take the keyboard away from your game.
  A game in exclusive full screen still covers it, so use borderless or windowed mode.

## The video board

**Video board** at the top opens it. The shortcuts of your sounds work there too, and those of your videos on the soundboard.

![The video board: a dancing cactus plays over the picture of the webcam, with a panel for each video below](docs/videos.png)

- **Add a video** with the **+** panel, or drop it on the window. **From file** takes MP4, WebM and whatever else Chrome can play, up to
  15 minutes and 500 MB each. **From YouTube** works like it does for sounds, and adds videos with their picture, at up to 720p.
- **The picture at the top** is what other people see while the camera is on. Without it, videos play in InPerson8 only.
- **One video plays at a time**, with its sound. The sound goes to your virtual mic if you have one, and you hear it either way.
- **The place:** a video plays in the center, at half the size of the picture. Press the frame icon to put it somewhere else: drag it, or
  drag a corner to resize it. The arrow keys, + and - do the same. Double-click to put it back.
- **Loop** plays a video until you press it again. **Mute**, the speaker icon, plays it without its sound.
- **Green screens** go away by themselves when you add a video that has one, and InPerson8 tells you. To bring the
  background back, open the video in the timeline and press the icon with the person. It works for every video with green around the edges,
  because some grass looks like a green screen, and some green screens do not.

## Other things

The welcome screen greets you with a different name every time. To see your own, enter it in the settings.

## The timeline

![The editor: a video being cropped, above two lanes with clips, a playhead and the tools](docs/editor.png)

It works like the one in Premiere Pro, with one lane until you add more (up to 8). Nothing you do changes the original file. Only you
hear the editor.

| Key | What it does |
| --- | --- |
| V, C | Select, razor. Shift+click with the razor cuts every lane |
| Space | Play or pause |
| Ctrl+K, Ctrl+Shift+K | Cut at the playhead, in every lane with Shift |
| Delete, Shift+Delete | Delete, delete and close the gap |
| S | Snapping on or off |
| Ctrl+Z, Ctrl+Shift+Z | Undo, redo |
| Left, Right, Up, Down | Move the playhead a little, or to the previous or next cut |
| -, =, \ | Zoom out, zoom in, show everything. Ctrl+scroll zooms too |

Drag a clip to move it and its ends to trim it. Dropping it on another clip covers that part. Hold Ctrl to push the other clip back
instead. Click the name at the top left to rename the sound or video. The arrow next to it goes back to the board, and asks first if something is
not saved. Saving removes the empty space before the first clip.

A video has its picture above the timeline, and every change to a clip changes its picture and its sound together. You can add other videos
and audio files to it. Where clips with a picture overlap, the top lane is the one you see. Where there is none, other people see only your
webcam.

**Crop** cuts off the edges of the picture. It finds black bars by itself. Drag the sides, the corners or all of the frame to change what is
kept, and double-click it to keep the whole picture. A crop counts for every clip of that video.

The knobs at the top right are for the selected clips. **Pitch** goes from an octave down to an octave up, in semitones, and the clip keeps
its length. To change only a part, cut the clip on both sides of it first. **Volume** makes a clip quieter or louder. Double-click a knob
to put it back.

## Updates

When InPerson8 starts, it looks on GitHub for a newer version and asks before installing it. **Not now** asks again next time.
**Don't ask again** stops looking until you tick **Look for updates when InPerson8 starts** in the settings. An update never restarts
InPerson8 while it passes on your voice or your camera, while you record or while the timeline is open. It waits until you close the app. Version 0.1.0
cannot do this, so install the next one by hand.

Other than that, InPerson8 only uses the internet when you open **From YouTube**. Your searches and downloads go from your PC straight
to YouTube, and the programs for it come from GitHub, also when they need an update. Your sounds, videos and recordings stay on your PC.

## Run it from the source

```
npm install
npm start
npm test
npm run dist
```

The last one makes the installer. A release needs three files from `dist`: the installer, its `.blockmap` and `latest.yml`. Without them,
installed copies do not see the update. Sounds, videos, settings and the programs for YouTube are in `%APPDATA%\InPerson8`.

## Credits

[Electron](https://www.electronjs.org/), [electron-updater](https://www.electron.build/), [koffi](https://koffi.dev/) under the MIT license, and the [Instrument Sans](https://github.com/Instrument/instrument-sans) font under the SIL
Open Font License. [yt-dlp](https://github.com/yt-dlp/yt-dlp) and [QuickJS-ng](https://github.com/quickjs-ng/quickjs) find the sounds on
YouTube. They are separate programs with their own licenses, and are not part of InPerson8. Neither is [OBS](https://obsproject.com/), whose virtual camera shows your videos. The names on the welcome screen come from the
[popular names by country dataset](https://github.com/sigpwned/popular-names-by-country-dataset), which collects them from Wikipedia. The logo was generated with ChatGPT and redrawn as SVG. InPerson8 is under the [MIT license](LICENSE).
