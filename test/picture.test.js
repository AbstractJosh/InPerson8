const test = require('node:test');
const assert = require('node:assert/strict');
const { backdropOf, boxOf, CENTER, coverOf, cutOut, FRAME, moved, resized, toNV12 } = require('../ui/picture');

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

// A picture of 100 x 60 with `edge` all around and `middle` in the middle.
function pictureOf(edge, middle = [200, 40, 40]) {
  const [width, height] = [100, 60];
  const pixels = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) pixels.push(...(x > 20 && x < 80 && y > 10 ? middle : edge), 255);
  return { width, height, data: Uint8ClampedArray.from(pixels) };
}

test('a green screen is found by the edges of the picture', () => {
  for (const green of [[0, 177, 64], [0, 255, 0], [60, 160, 70], [70, 140, 80]]) assert.equal(backdropOf(pictureOf(green))?.sure, true, green.join());
  for (const grass of [[80, 130, 50], [60, 140, 40]]) assert.equal(backdropOf(pictureOf(grass))?.sure, false, grass.join()); // the user can still remove it
  for (const other of [[0, 0, 0], [255, 255, 255], [100, 160, 230], [200, 150, 120], [255, 255, 0]]) assert.equal(backdropOf(pictureOf(other)), null, other.join());
  assert.equal(backdropOf(pictureOf([20, 20, 20], [0, 177, 64])), null); // something green in the middle is not a background
});

test('the green goes, with its shadows and light spots, and the rest stays', () => {
  const { color } = backdropOf(pictureOf([10, 170, 70]));
  const after = (...pixel) => {
    const pixels = Uint8ClampedArray.from([...pixel, 255]);
    cutOut(pixels, color);
    return [...pixels];
  };
  for (const green of [[10, 170, 70], [30, 190, 90], [8, 120, 50], [0, 177, 64]]) assert.equal(after(...green)[3], 0, green.join());
  for (const pixel of [[0, 0, 0], [255, 255, 255], [128, 128, 128], [200, 150, 120], [90, 60, 40], [220, 30, 30], [30, 60, 200], [250, 220, 40]]) assert.deepEqual(after(...pixel), [...pixel, 255], pixel.join());
  const [red, green, blue, alpha] = after(100, 160, 95); // half of an edge
  assert.ok(alpha > 0 && alpha < 255 && green <= Math.max(red, blue), 'an edge is partly there, and not green');
});

test('a green screen that is brighter in the middle than along the edges goes too', () => {
  const { color } = backdropOf(pictureOf([30, 80, 35]));
  for (const green of [[30, 80, 35], [60, 160, 70], [75, 200, 88], [50, 170, 60]]) {
    const pixels = Uint8ClampedArray.from([...green, 255]);
    cutOut(pixels, color);
    assert.equal(pixels[3], 0, green.join());
  }
  for (const pixel of [[40, 40, 40], [255, 255, 255], [200, 150, 120], [250, 220, 40], [30, 60, 200]]) {
    const pixels = Uint8ClampedArray.from([...pixel, 255]);
    cutOut(pixels, color);
    assert.deepEqual([...pixels], [...pixel, 255], pixel.join());
  }
});
