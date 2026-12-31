# Pitch for clips

Status: approved on 2026-12-31.

## Intent

Raise or lower the pitch of audio in the timeline, for all of a sound or for one word of it.

## Decided with Joshy

- A **Pitch** knob next to the one for the volume. It works on the selected clips.
- An octave down to an octave up, in semitones. Double-click puts it back.
- A clip keeps its length, so cuts and timing stay where they are.

## Approaches

1. **Same length (picked).** Only the pitch changes. Electron cannot do this for a sound that is saved, so InPerson8 does it itself.
   Large steps can sound a bit warbly.
2. **Like a tape.** Higher is faster and shorter, lower is slower and longer. Built in and clean, but the knob would change the size
   of clips, and a lowered clip could run into the next one.

## How it works

A clip gets a `pitch` in semitones, from -12 to 12. A clip without one, from before this version, has 0. To play a pitched clip,
`ui/pitch.js` first stretches the sound: it makes it longer or shorter at the same pitch, by overlapping short pieces where they fit
best (WSOLA). Played that much faster or slower, it has its old length again and a new pitch. Both the editor and the board play
through `schedule` in `ui/timeline.js`, so the change goes there once.

- Only the part of a file that clips use is stretched. The two halves of a cut clip share it, so there is no click at the cut.
- The knob shows no numbers, so a pitched clip says it next to its length: `0:01.90  +3`.
- The original file does not change. Nor do the waveforms, because a pitched sound is as loud as before.

## Not in this version

Changing the speed, steps smaller than a semitone, and keeping voices natural (formants).
