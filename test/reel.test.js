const { test } = require('node:test');
const assert = require('node:assert/strict');
globalThis.shotsOf = require('../ui/timeline').shotsOf;

// A film that seeks at once, and counts how often.
function fakeFilm() {
  let time = 0;
  return {
    src: '', paused: true, seeking: false, ended: false, readyState: 4, seeks: 0, duration: NaN,
    get currentTime() { return time; },
    set currentTime(to) { time = to; this.seeks++; },
    play() { this.paused = false; return Promise.resolve(); },
    pause() { this.paused = true; },
    addEventListener() {}, removeAttribute() { this.src = ''; }, load() {},
  };
}
globalThis.document = { createElement: fakeFilm };
const { createReel } = require('../ui/reel');

const film = (file, start, from, to, more = {}) => ({ id: `${file}${start}`, file: `${file}.wav`, lane: 0, start, in: from, out: to, gain: 1, picture: { file: `${file}.mp4`, shift: 0 }, ...more });
const seen = (look) => look && [look.file, look.film.currentTime];

test('at a cut the film that was waiting there takes over, without looking for its place', async () => {
  const reel = createReel();
  await reel.open([film('a', 0, 10, 13), film('b', 3, 20, 22), film('a', 5, 40, 41)]);
  const first = reel.at(0);
  assert.deepEqual(seen(first), ['a.mp4', 10]);
  for (const [time, file, at] of [[3, 'b.mp4', 20], [5, 'a.mp4', 40]]) {
    const waiting = reel.films.find((each) => each.paused);
    const { seeks } = waiting;
    const look = reel.at(time);
    assert.equal(look.film, waiting);
    assert.deepEqual([...seen(look), look.film.paused, seeks], [file, at, false, look.film.seeks]);
  }
});

test('where there is no picture nothing is shown, and the next one is ready already', async () => {
  const reel = createReel();
  await reel.open([{ id: 'm', file: 'm.mp3', lane: 0, start: 0, in: 0, out: 9 }, film('a', 2, 10, 13, { lane: 1 }), film('b', 7, 20, 22, { lane: 1 })]);
  assert.equal(reel.at(0), null);
  assert.ok(reel.films.some((each) => each.src.endsWith('a.mp4') && each.currentTime === 10));
  assert.deepEqual(seen(reel.at(2)), ['a.mp4', 10]);
  assert.equal(reel.at(6), null);
  assert.ok(reel.films.every((each) => each.paused));
  assert.deepEqual(seen(reel.at(7)), ['b.mp4', 20]);
});

test('a loop goes back to a film that waits at the start', async () => {
  const reel = createReel();
  await reel.open([film('a', 0, 10, 13)]);
  const first = reel.at(0, { loop: true }).film;
  const again = reel.at(0, { loop: true });
  assert.equal(again.film, first); // it only just began
  first.currentTime = 12.9;
  reel.at(2.9, { loop: true });
  const second = reel.at(0.01, { loop: true });
  assert.notEqual(second.film, first);
  assert.equal(second.film.currentTime, 10);
  assert.equal(first.paused, true);
});

test('a change that does not concern the picture leaves it alone', () => {
  const reel = createReel();
  const clips = [film('a', 0, 10, 13)];
  reel.set(clips);
  const look = reel.at(1);
  assert.deepEqual(seen(look), ['a.mp4', 11]);
  const { seeks } = look.film;
  reel.set(clips.map((clip) => ({ ...clip, gain: 0.5, pitch: 3 })));
  assert.equal(reel.at(1).film.seeks, seeks);
  reel.set([film('a', 0, 11, 13)]);
  assert.deepEqual(seen(reel.at(1)), ['a.mp4', 12]);
});

test('while it does not play, the film stands still at the moment asked for', () => {
  const reel = createReel();
  reel.set([film('a', 0, 10, 13), film('b', 3, 20, 22)]);
  for (const [time, file, at] of [[1, 'a.mp4', 11], [2.5, 'a.mp4', 12.5], [4, 'b.mp4', 21], [0.5, 'a.mp4', 10.5]]) {
    const look = reel.at(time, { playing: false });
    assert.deepEqual([...seen(look), look.film.paused], [file, at, true]);
  }
  assert.deepEqual(seen(reel.at(5, { playing: false })), ['b.mp4', 22]); // the very end is still the last picture
});

test('in a loop, a picture that begins after the sound is ready in every round', async () => {
  const reel = createReel();
  await reel.open([{ id: 'm', file: 'm.mp3', lane: 0, start: 0, in: 0, out: 6 }, film('a', 2, 10, 13, { lane: 1 })]);
  for (const time of [0, 2, 4.9, 5.5]) reel.at(time, { loop: true });
  assert.equal(reel.at(0, { loop: true }), null);
  const waiting = reel.films.find((each) => each.currentTime === 10);
  const { seeks } = waiting;
  const look = reel.at(2, { loop: true });
  assert.deepEqual([look.film === waiting, look.film.seeks], [true, seeks]);
});

test('a crop comes with the picture, and changing it does not move the film', () => {
  const reel = createReel();
  const cropped = (x) => [film('a', 0, 10, 13, { picture: { file: 'a.mp4', shift: 0, crop: { x, y: 0, width: 0.5, height: 1 } } })];
  reel.set(cropped(0.1));
  const look = reel.at(1);
  assert.equal(look.crop.x, 0.1);
  look.film.currentTime = 11.05; // it plays, not quite in step
  const { seeks } = look.film;
  reel.set(cropped(0.2));
  const next = reel.at(1);
  assert.deepEqual([next.film === look.film, next.crop.x, next.film.seeks], [true, 0.2, seeks]);
});
