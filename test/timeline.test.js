const test = require('node:test');
const assert = require('node:assert/strict');
const { cut, dock, drop, duration, move, plan, remove, removeLane, shotsOf, shownAt, snap, snapMove, trim } = require('../ui/timeline');

const clip = (id, start, length, more = {}) => ({ id, file: 'a.wav', lane: 0, start, in: 0, out: length, gain: 1, ...more });
// What matters about a clip, in order of place: lane, start, in, out
const shape = (clips) => clips.map((c) => [c.lane, c.start, c.in, c.out]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);

test('a timeline lasts until its last clip ends', () => {
  assert.equal(duration([]), 0);
  assert.equal(duration([clip('a', 0, 5), clip('b', 3, 1)]), 5);
  assert.equal(duration([clip('a', 0, 5), clip('b', 4, 3, { lane: 1 })]), 7);
});

test('docking closes the empty space at the start, and keeps the clips where they are to each other', () => {
  assert.deepEqual(shape(dock([clip('a', 2, 1), clip('b', 4, 1), clip('c', 2.5, 1, { lane: 1 })])), [[0, 0, 0, 1], [0, 2, 0, 1], [1, 0.5, 0, 1]]);
  const already = [clip('a', 0, 1), clip('b', 3, 1)];
  assert.deepEqual(dock(already), already);
  assert.deepEqual(dock([]), []);
});

test('a cut splits the clip under it into two that play on seamlessly', () => {
  const cutUp = cut([clip('a', 1, 4, { in: 2, out: 6 })], 2);
  assert.deepEqual(shape(cutUp), [[0, 1, 2, 3], [0, 2, 3, 6]]);
  assert.notEqual(cutUp[0].id, cutUp[1].id);
});

test('a cut on an edge or in a gap changes nothing', () => {
  const clips = [clip('a', 1, 4)];
  for (const time of [0, 1, 5, 9]) assert.deepEqual(cut(clips, time), clips);
});

test('a cut can keep to one lane', () => {
  const clips = [clip('a', 0, 4), clip('b', 0, 4, { lane: 1 })];
  assert.deepEqual(shape(cut(clips, 2, 1)), [[0, 0, 0, 4], [1, 0, 0, 2], [1, 2, 2, 4]]);
  assert.equal(cut(clips, 2).length, 4);
});

test('a clip dropped on another covers that part of it', () => {
  assert.deepEqual(shape(drop([clip('a', 0, 10)], [clip('b', 4, 2)])), [[0, 0, 0, 4], [0, 4, 0, 2], [0, 6, 6, 10]]);
  assert.deepEqual(shape(drop([clip('a', 4, 2)], [clip('b', 0, 10)])), [[0, 0, 0, 10]]);
  assert.deepEqual(shape(drop([clip('a', 0, 5)], [clip('b', 3, 5)])), [[0, 0, 0, 3], [0, 3, 0, 5]]);
  assert.deepEqual(shape(drop([clip('a', 3, 5)], [clip('b', 0, 5)])), [[0, 0, 0, 5], [0, 5, 2, 5]]);
});

test('a clip dropped on one lane leaves the others alone', () => {
  assert.deepEqual(shape(drop([clip('a', 0, 5)], [clip('b', 0, 5, { lane: 1 })])), [[0, 0, 0, 5], [1, 0, 0, 5]]);
});

test('an inserted clip pushes what follows out of the way', () => {
  assert.deepEqual(shape(drop([clip('a', 0, 4), clip('c', 4, 1)], [clip('b', 2, 3)], true)), [[0, 0, 0, 2], [0, 2, 0, 3], [0, 5, 2, 4], [0, 7, 0, 1]]);
});

test('moved clips keep their distance and stop at the start and the last lane', () => {
  const clips = [clip('a', 1, 1), clip('b', 3, 1), clip('c', 8, 1)];
  assert.deepEqual(shape(move(clips, ['a', 'b'], -5, 0, 1)), [[0, 0, 0, 1], [0, 2, 0, 1], [0, 8, 0, 1]]);
  assert.deepEqual(shape(move(clips, ['a', 'b'], 1, 3, 2)), [[0, 8, 0, 1], [1, 2, 0, 1], [1, 4, 0, 1]]);
});

test('trimming the start moves the start, not the sound', () => {
  assert.deepEqual(shape(trim([clip('a', 2, 4)], 'a', 'in', 3, 4)), [[0, 3, 1, 4]]);
});

test('trimming stops at the ends of the file, at the neighbours and before nothing is left', () => {
  const clips = [clip('a', 0, 2), clip('b', 3, 2, { in: 5, out: 7 }), clip('c', 6, 1)];
  const b = (edge, time) => trim(clips, 'b', edge, time, 8).find(({ id }) => id === 'b');
  assert.equal(b('in', 0).start, 2); // a ends there
  assert.equal(b('in', 0).in, 4);
  assert.equal(b('out', 9).out, 8); // c starts at 6, and the file ends at 8: the same place
  assert.equal(trim(clips, 'b', 'out', 9, 7.5).find(({ id }) => id === 'b').out, 7.5);
  const least = b('in', 99);
  assert.ok(least.out - least.in > 0 && least.out - least.in < 0.05);
  assert.equal(trim([clip('a', 4, 2, { in: 1, out: 3 })], 'a', 'in', 0, 3)[0].start, 3); // nothing before the file starts
});

test('deleting leaves a gap, ripple deleting closes it in that lane', () => {
  const clips = [clip('a', 0, 2), clip('b', 2, 3), clip('c', 5, 1), clip('d', 5, 1, { lane: 1 })];
  assert.deepEqual(shape(remove(clips, ['b'])), [[0, 0, 0, 2], [0, 5, 0, 1], [1, 5, 0, 1]]);
  assert.deepEqual(shape(remove(clips, ['b'], true)), [[0, 0, 0, 2], [0, 2, 0, 1], [1, 5, 0, 1]]);
  assert.deepEqual(shape(remove(clips, ['a', 'b'], true)), [[0, 0, 0, 1], [1, 5, 0, 1]]);
});

test('removing a lane takes its clips and moves the lanes below up', () => {
  const clips = [clip('a', 0, 1), clip('b', 0, 2, { lane: 1 }), clip('c', 0, 3, { lane: 2 })];
  assert.deepEqual(shape(removeLane(clips, 1)), [[0, 0, 0, 1], [1, 0, 0, 3]]);
});

test('snapping goes to the nearest point in reach', () => {
  assert.equal(snap(1.02, [0, 1, 1.1], 0.05), 1);
  assert.equal(snap(1.07, [0, 1, 1.1], 0.05), 1.1);
  assert.equal(snap(1.5, [0, 1, 2], 0.05), 1.5);
});

test('playing from the middle skips what is over and starts inside the clip under it', () => {
  const clips = [clip('a', 0, 2), clip('b', 2, 4, { in: 10, out: 14 }), clip('c', 7, 1)];
  assert.deepEqual(plan(clips, 3).map(({ clip: { id }, delay, offset, length }) => [id, delay, offset, length]), [['b', 0, 11, 3], ['c', 4, 0, 1]]);
});

test('moved clips snap with whichever end is nearest to something', () => {
  const points = [0, 1];
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
  near(snapMove([1.8, 3.8], -0.78, points, 0.034), -0.8); // the start is 0.02 from the 1, the end is near nothing
  near(snapMove([1.8, 3.8], -2.79, points, 0.034), -2.8); // now the end is
  near(snapMove([1.8, 3.8], -0.5, points, 0.034), -0.5);
  // Rounding must not count as something near: this once kept every other move from snapping.
  for (let i = 1; i < 200; i++) near(snapMove([1.8, 3.8 + i / 7], -0.78, points, 0.034), -0.8);
});

// ---- Pictures ----

const film = (file, start, from, to, more = {}) => ({ id: `${file}${start}`, file: `${file}.wav`, lane: 0, start, in: from, out: to, picture: { file: `${file}.mp4`, shift: 0 }, ...more });

test('a video that was not cut is one shot', () => {
  assert.deepEqual(shotsOf([film('a', 0, 0, 8)]), [{ file: 'a.mp4', at: 0, from: 0, to: 8 }]);
  assert.deepEqual(shotsOf([film('a', 0, 5, 8, { picture: { file: 'a.mp4', shift: 60 } })]), [{ file: 'a.mp4', at: 65, from: 0, to: 3 }]);
  assert.deepEqual(shotsOf([]), []);
});

test('a cut only begins a new shot when the picture jumps', () => {
  const [first, second] = cut([film('a', 0, 0, 8)], 3);
  assert.deepEqual(shotsOf([second, first]), [{ file: 'a.mp4', at: 0, from: 0, to: 8 }]);
  assert.deepEqual(shotsOf([first, { ...second, start: 3, in: 5 }]), [{ file: 'a.mp4', at: 0, from: 0, to: 3 }, { file: 'a.mp4', at: 5, from: 3, to: 6 }]);
  assert.deepEqual(shotsOf([first, film('b', 3, 0, 2)]), [{ file: 'a.mp4', at: 0, from: 0, to: 3 }, { file: 'b.mp4', at: 0, from: 3, to: 5 }]);
});

test('the picture of the top lane is shown, sound has none, and a gap is a gap', () => {
  const music = { id: 'm', file: 'm.mp3', lane: 0, start: 0, in: 0, out: 20 };
  assert.deepEqual(shotsOf([music, film('a', 0, 0, 8, { lane: 2 }), film('b', 2, 0, 3, { lane: 1 }), film('c', 10, 0, 1, { lane: 3 })]), [
    { file: 'a.mp4', at: 0, from: 0, to: 2 }, { file: 'b.mp4', at: 0, from: 2, to: 5 }, { file: 'a.mp4', at: 5, from: 5, to: 8 }, { file: 'c.mp4', at: 0, from: 10, to: 11 },
  ]);
  assert.deepEqual(shotsOf([music]), []);
});

test('a cropped picture is a shot of its own', () => {
  const crop = { x: 0, y: 0.1, width: 1, height: 0.8 };
  const [first, second] = cut([film('a', 0, 0, 8)], 3);
  const cropped = (clip, how) => ({ ...clip, picture: { ...clip.picture, crop: how } });
  assert.deepEqual(shotsOf([first, cropped(second, crop)]), [{ file: 'a.mp4', at: 0, from: 0, to: 3 }, { file: 'a.mp4', at: 3, from: 3, to: 8, crop }]);
  assert.deepEqual(shotsOf([cropped(first, crop), cropped(second, { ...crop })]), [{ file: 'a.mp4', at: 0, from: 0, to: 8, crop }]);
});

test('the clip that is seen is the top one with a picture', () => {
  const music = { id: 'm', file: 'm.mp3', lane: 0, start: 0, in: 0, out: 20 };
  const [low, high] = [film('a', 0, 0, 8, { lane: 2 }), film('b', 2, 0, 3, { lane: 1 })];
  assert.deepEqual([0, 2, 4.9, 5, 8].map((time) => shownAt([music, low, high], time)?.id), ['a0', 'b2', 'b2', 'a0', undefined]);
});
