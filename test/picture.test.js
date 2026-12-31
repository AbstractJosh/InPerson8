const test = require('node:test');
const assert = require('node:assert/strict');
const { boxOf, CENTER, coverOf, FRAME, moved, resized, toNV12 } = require('../ui/picture');

test('a video fits in its box and keeps its shape', () => {
  assert.deepEqual(FRAME, { width: 1280, height: 720 });
  assert.deepEqual(boxOf(CENTER, { width: 1920, height: 1080 }), { x: 320, y: 180, width: 640, height: 360 });
  assert.deepEqual(boxOf(CENTER, { width: 1080, height: 1920 }), { x: 538.75, y: 180, width: 202.5, height: 360 });
  assert.deepEqual(boxOf(CENTER, { width: 2560, height: 720 }), { x: 320, y: 270, width: 640, height: 180 });
  assert.deepEqual(boxOf({ x: 0, y: 1, size: 1 }, { width: 640, height: 360 }), { x: -640, y: 360, width: 1280, height: 720 });
});

test('the webcam fills the frame', () => {
  assert.deepEqual(coverOf({ width: 1920, height: 1080 }), { x: 0, y: 0, width: 1920, height: 1080 });
  assert.deepEqual(coverOf({ width: 640, height: 480 }), { x: 0, y: 60, width: 640, height: 360 });
  assert.deepEqual(coverOf({ width: 2560, height: 720 }), { x: 640, y: 0, width: 1280, height: 720 });
});

test('a place stays within the frame, and a video never gets lost', () => {
  assert.deepEqual(moved(CENTER, 0.25, 0.25), { x: 0.75, y: 0.75, size: 0.5 });
  assert.deepEqual(moved(CENTER, 0.9, -0.1), { x: 1, y: 0.4, size: 0.5 });
  assert.deepEqual(moved(CENTER, -2, 2), { x: 0, y: 1, size: 0.5 });
  assert.equal(resized(CENTER, 1.5).size, 0.75);
  assert.equal(resized(CENTER, 5).size, 1);
  assert.equal(resized(CENTER, 0.01).size, 0.1);
  assert.deepEqual(CENTER, { x: 0.5, y: 0.5, size: 0.5 });
});

test('pixels become what the camera wants', () => {
  const all = (...color) => Uint8ClampedArray.from(Array(4).fill([...color, 255]).flat());
  const made = (pixels) => {
    const out = new Uint8Array(6);
    toNV12(pixels, 2, 2, out);
    return [...out];
  };
  assert.deepEqual(made(all(255, 255, 255)), [235, 235, 235, 235, 128, 128]);
  assert.deepEqual(made(all(0, 0, 0)), [16, 16, 16, 16, 128, 128]);
  assert.deepEqual(made(all(192, 0, 0)), [66, 66, 66, 66, 100, 212]);
});

test('every pixel lands in its own place', () => {
  const pixels = new Uint8ClampedArray(4 * 2 * 4).fill(255); // 4 wide, 2 high, white
  pixels.fill(0, 4 * 4 + 3 * 4, 4 * 4 + 3 * 4 + 3); // the last one black
  const out = new Uint8Array(12);
  toNV12(pixels, 4, 2, out);
  assert.deepEqual([...out], [235, 235, 235, 235, 235, 235, 235, 16, 128, 128, 128, 128]);
});
