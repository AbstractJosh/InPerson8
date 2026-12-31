# Clip Pitch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** A knob in the timeline that changes the pitch of the selected clips and not their length.

**Architecture:** `ui/pitch.js` stretches samples (no Web Audio, so Node can test it). `schedule` in `ui/timeline.js` plays the stretched
sound at `2 ** (pitch / 12)` times the speed. The editor's volume knob code becomes one function that makes both knobs.

**Tech Stack:** Web Audio, `node --test`. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-31-clip-pitch-design.md`

## Global Constraints

- `clip.pitch` is in semitones, -12 to 12. Missing means 0.
- A clip's `start`, `in` and `out` never change because of its pitch.
- The window can be as small as 640 by 420, and the toolbar has to fit.

## Review Focus

- A sound from before this version: plays, opens and closes without asking to save.
- A pitched clip that is cut: no click at the cut.
- Play while stretching takes a moment: lanes still start together and the playhead is right.
- Turning the knob while it plays, undo after it, and several clips with different pitches.
- A long file: the window must not hang for seconds.

## Task 1: Stretching

**Files:** create `ui/pitch.js`, `test/pitch.test.js`.

**Produces:** `stretch(channels, from, to, rate) -> Float32Array[]`: samples `from` to `to` of every channel, `rate` times as long.

- [ ] Tests: the length is `rate` times as long; a 440 Hz tone stays 440 Hz and as loud, at -12, -5, 7 and 12 semitones; both channels
  are cut at the same places; a click stays within 20 ms of its place; silence stays silence.
- [ ] Implement, and time it on a minute of stereo.

## Task 2: Playing and saving

**Files:** modify `ui/timeline.js`, `src/library.js`, `ui/files.js`, `ui/board.html`, `test/library.test.js`.

**Produces:** `stretchAll(clips, buffers)`, which `play` calls before it reads the clock. `schedule` and `render` take pitched clips.

- [ ] Test: the library accepts `pitch` from -12 to 12 and none, and refuses 13 and text.
- [ ] Implement.

## Task 3: The knob

**Files:** modify `ui/editor.js`, `ui/board.html`, `ui/style.css`, `README.md`.

- [ ] One function makes the volume and the pitch knob. The clip's label shows the pitch.
- [ ] Try it in the app, at 800 by 600 and at 640 by 420: every line of Review Focus.
