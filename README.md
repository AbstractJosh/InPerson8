<img src="assets/icon.png" alt="" width="96">

# InPerson8

A small soundboard that stays on top of your other windows. Play a sound with a click or a shortcut: you hear it, and so do the
people on your call or in your game.

It runs on 64-bit Windows 10 and 11.

![The board: panels with a waveform, a shortcut and a volume knob each](docs/board.png)

## Let other people hear it

Windows does not let an app put sound into your real microphone. InPerson8 mixes your voice and your sounds, and sends both to a
**virtual mic** that your other apps use instead.

1. Install a virtual mic. [VB-CABLE](https://vb-audio.com/Cable/) is free to download. If you have Steam, you may already have
   one: **Steam Streaming Microphone**, which Windows may have turned off.
2. Open the settings in InPerson8. It finds the virtual mic, and says so if you still have to turn it on in Windows.
3. In Discord or your game, choose that virtual mic as your microphone, for example **CABLE Output**.
4. Turn off noise suppression there, or it may remove your sounds.

Keep InPerson8 open while you talk. Your voice goes through it. It only opens your microphone when there is a virtual mic to send it to.

## The board

- **Add sounds** with the button or by dropping files on the window: MP3, WAV, OGG, Opus, FLAC, M4A, and the sound of MP4 and WebM
  videos, up to 15 minutes each. InPerson8 keeps its own copy.
- **Volume:** drag a knob up or down, scroll on it, or double-click to put it back. The bar at the bottom is the master volume. It
  does not change your voice.
- **Shortcuts, name, editing:** press the dots on a panel, or right-click it. Shortcuts work in every app. A key on its own, such as
  F6, stops working elsewhere while InPerson8 is open.
- **The pin** keeps the board on top. While it is on, clicking the board does not take the keyboard away from your game.
  A game in exclusive full screen still covers it, so use borderless or windowed mode.

## The timeline

![The editor: two lanes with clips, a playhead and the tools](docs/editor.png)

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
instead. The knob at the top right sets the volume of the selected clips.

## Run it from the source

```
npm install
npm start
npm test
npm run dist
```

The last one makes an installer in `dist/`. It is not signed, so Windows may warn about it. Sounds and settings are in
`%APPDATA%\InPerson8`.

## Credits

[Electron](https://www.electronjs.org/), and the [Instrument Sans](https://github.com/Instrument/instrument-sans) font under the SIL
Open Font License. The names on the welcome screen come from the
[popular names by country dataset](https://github.com/sigpwned/popular-names-by-country-dataset), which collects them from Wikipedia. The logo was generated with ChatGPT and redrawn as SVG. InPerson8 is under the [MIT license](LICENSE).
