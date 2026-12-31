// The rules of the timeline, without anything on screen. All times are in seconds.
// A clip plays its file from `in` to `out`, beginning at `start`. Its `pitch`, in semitones, does not change that. Clips in one lane never overlap.
const SHORTEST = 0.01;
const NEAR = 1e-6; // times closer than this are the same

const end = (clip) => clip.start + clip.out - clip.in;
const duration = (clips) => Math.max(0, ...clips.map(end));

// Moves everything to the left together, until the first clip is at the start.
function dock(clips) {
  const first = Math.min(...clips.map(({ start }) => start));
  return clips.map((clip) => ({ ...clip, start: clip.start - first }));
}

// What is left of a clip after `time`, and before it.
const after = (clip, time) => ({ ...clip, id: crypto.randomUUID(), start: time, in: clip.in + time - clip.start });
const before = (clip, time) => ({ ...clip, out: clip.in + time - clip.start });

// Splits what is under `time`, in one lane or in all.
function cut(clips, time, lane = null) {
  return clips.flatMap((clip) => (
    (lane === null || clip.lane === lane) && time > clip.start + NEAR && time < end(clip) - NEAR ? [before(clip, time), after(clip, time)] : [clip]
  ));
}

// Puts clips on the timeline. They cover what was there or, when inserted, push it back.
function drop(rest, placed, insert = false) {
  if (insert && placed.length) {
    const from = Math.min(...placed.map(({ start }) => start));
    const length = duration(placed) - from;
    const lanes = placed.map(({ lane }) => lane);
    rest = rest
      .flatMap((clip) => (lanes.includes(clip.lane) ? cut([clip], from) : [clip]))
      .map((clip) => (lanes.includes(clip.lane) && clip.start >= from - NEAR ? { ...clip, start: clip.start + length } : clip));
  }
  for (const over of placed) {
    rest = rest.flatMap((clip) => {
      if (clip.lane !== over.lane || clip.start >= end(over) - NEAR || end(clip) <= over.start + NEAR) return [clip];
      return [
        ...(clip.start < over.start - NEAR ? [before(clip, over.start)] : []),
        ...(end(clip) > end(over) + NEAR ? [after(clip, end(over))] : []),
      ];
    });
  }
  return [...rest, ...placed];
}

const between = (value, low, high) => Math.min(Math.max(value, low), high);

function move(clips, ids, seconds, lanesDown, lanes, insert = false) {
  const moving = clips.filter(({ id }) => ids.includes(id));
  if (!moving.length) return clips;
  const time = Math.max(seconds, -Math.min(...moving.map(({ start }) => start)));
  const laneNumbers = moving.map(({ lane }) => lane);
  const down = between(lanesDown, -Math.min(...laneNumbers), lanes - 1 - Math.max(...laneNumbers));
  return drop(clips.filter(({ id }) => !ids.includes(id)), moving.map((clip) => ({ ...clip, start: clip.start + time, lane: clip.lane + down })), insert);
}

// Drags one edge ('in' or 'out') of a clip to `time`.
function trim(clips, id, edge, time, fileLength) {
  const clip = clips.find((other) => other.id === id);
  const neighbours = clips.filter((other) => other !== clip && other.lane === clip.lane);
  if (edge === 'in') {
    const free = Math.max(0, clip.start - clip.in, ...neighbours.filter((other) => end(other) <= clip.start + NEAR).map(end));
    const start = between(time, free, end(clip) - SHORTEST);
    return clips.map((other) => (other === clip ? { ...clip, start, in: clip.in + start - clip.start } : other));
  }
  const free = Math.min(clip.start + fileLength - clip.in, ...neighbours.filter(({ start }) => start >= end(clip) - NEAR).map(({ start }) => start));
  return clips.map((other) => (other === clip ? before(clip, between(time, clip.start + SHORTEST, free)) : other));
}

function remove(clips, ids, ripple = false) {
  const gone = clips.filter(({ id }) => ids.includes(id));
  const rest = clips.filter(({ id }) => !ids.includes(id));
  if (!ripple) return rest;
  return rest.map((clip) => {
    const closed = gone.filter(({ lane, start }) => lane === clip.lane && start < clip.start);
    return { ...clip, start: clip.start - closed.reduce((sum, other) => sum + other.out - other.in, 0) };
  });
}

const removeLane = (clips, lane) => clips.filter((clip) => clip.lane !== lane).map((clip) => (clip.lane > lane ? { ...clip, lane: clip.lane - 1 } : clip));

function snap(time, points, reach) {
  const nearest = points.reduce((best, point) => (Math.abs(point - time) < Math.abs(best - time) ? point : best), Infinity);
  return Math.abs(nearest - time) <= reach ? nearest : time;
}

// How far to move clips that would move by `by`, so that whichever of their ends is nearest to a point lands on it.
function snapMove(ends, by, points, reach) {
  const nudges = ends.flatMap((time) => points.map((point) => point - time - by)).filter((nudge) => Math.abs(nudge) <= reach);
  return by + nudges.reduce((best, nudge) => (Math.abs(nudge) < Math.abs(best) ? nudge : best), nudges[0] ?? 0);
}

// What to start, and when, to hear the timeline from `from` on.
function plan(clips, from) {
  return clips.filter((clip) => end(clip) > from + NEAR).map((clip) => {
    const skipped = Math.max(0, from - clip.start);
    return { clip, delay: Math.max(0, clip.start - from), offset: clip.in + skipped, length: clip.out - clip.in - skipped };
  });
}

// The clip that is seen at `time`: the top one with a picture.
const shownAt = (clips, time) => clips
  .filter((clip) => clip.picture && clip.start <= time && end(clip) > time)
  .reduce((top, clip) => (top && top.lane < clip.lane ? top : clip), undefined);

// What to show, in order: parts with one picture and no break in it, each from second `at` of its `file`, and which part of it if it is cropped.
function shotsOf(clips) {
  const pictures = clips.filter(({ picture }) => picture);
  const times = [...new Set(pictures.flatMap((clip) => [clip.start, end(clip)]))].sort((a, b) => a - b);
  const shots = [];
  times.slice(1).forEach((to, i) => {
    const from = times[i];
    if (to - from < NEAR) return;
    const seen = shownAt(pictures, (from + to) / 2);
    if (!seen) return;
    const { picture: { file, shift, crop }, start, in: first } = seen;
    const at = first + shift + from - start;
    const before = shots.at(-1);
    const isSame = before?.file === file && JSON.stringify(before.crop) === JSON.stringify(crop) && Math.abs(before.to - from) < NEAR && Math.abs(before.at + from - before.from - at) < NEAR;
    if (isSame) before.to = to; // cut, but nothing was taken away
    else shots.push({ file, at, from, to, ...(crop && { crop }) });
  });
  return shots;
}

const stretches = new WeakMap(); // sound -> its stretched copies: { pitch, from, to, buffer }

// Prepares the pitched clips. That takes about half a second for every minute of sound, so do it before reading the clock.
// ponytail: the window waits for it. Move it to a worker if people pitch sounds of many minutes.
function stretchAll(clips, buffers) {
  for (const [file, sound] of buffers) {
    const pitched = clips.filter((clip) => clip.file === file && clip.pitch);
    const copies = [...new Set(pitched.map(({ pitch }) => pitch))].map((pitch) => {
      // One copy for all clips with this pitch, so that a cut between two of them cannot be heard.
      const alike = pitched.filter((clip) => clip.pitch === pitch);
      const from = Math.floor(Math.min(...alike.map((clip) => clip.in)) * sound.sampleRate);
      const to = Math.ceil(Math.max(...alike.map((clip) => clip.out)) * sound.sampleRate);
      const known = stretches.get(sound)?.find((copy) => copy.pitch === pitch && copy.from <= from && copy.to >= to);
      if (known) return known;
      const channels = Array.from({ length: sound.numberOfChannels }, (_, channel) => sound.getChannelData(channel));
      const stretched = stretch(channels, from, to, speedOf(pitch));
      const buffer = new AudioBuffer({ length: stretched[0].length, numberOfChannels: stretched.length, sampleRate: sound.sampleRate });
      stretched.forEach((samples, channel) => buffer.copyToChannel(samples, channel));
      return { pitch, from, to, buffer };
    });
    stretches.set(sound, copies); // without the ones that no clip uses any more
  }
}

const speedOf = (pitch) => 2 ** (pitch / 12); // that raises a sound by so many semitones

// Plays the timeline into `output`. Returns what was started, so that it can be stopped.
function schedule(context, output, clips, buffers, from = 0, when = 0) {
  stretchAll(clips, buffers);
  return plan(clips, from).map(({ clip, delay, offset, length }) => {
    const sound = buffers.get(clip.file);
    const copy = clip.pitch ? stretches.get(sound).find(({ pitch }) => pitch === clip.pitch) : { buffer: sound, from: 0 };
    const speed = speedOf(clip.pitch || 0);
    const source = new AudioBufferSourceNode(context, { buffer: copy.buffer, playbackRate: speed });
    source.connect(new GainNode(context, { gain: clip.gain })).connect(output);
    source.start(when + delay, (offset - copy.from / sound.sampleRate) * speed, length * speed);
    return source;
  });
}

// The timeline as one piece of sound.
function render(clips, buffers, sampleRate = 48000) {
  const context = new OfflineAudioContext(2, Math.max(1, Math.ceil(duration(clips) * sampleRate)), sampleRate);
  schedule(context, context.destination, clips, buffers);
  return context.startRendering();
}

if (typeof module !== 'undefined') module.exports = { cut, dock, drop, duration, end, move, plan, remove, removeLane, shotsOf, shownAt, snap, snapMove, trim };
