const test = require('node:test');
const assert = require('node:assert/strict');
const { backdropOf, boxOf, CENTER, coverOf, cropOf, cutOut, FRAME, moved, recropped, resized, toNV12, withoutBars } = require('../ui/picture');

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

// ---- Cropping ----

const round = (crop) => crop && Object.fromEntries(Object.entries(crop).map(([name, value]) => [name, +value.toFixed(3)]));

test('a crop is a part of the picture, and without one it is all of it', () => {
  assert.deepEqual(cropOf(undefined, { width: 1280, height: 720 }), { x: 0, y: 0, width: 1280, height: 720 });
  assert.deepEqual(cropOf({ x: 0.25, y: 0.1, width: 0.5, height: 0.8 }, { width: 1280, height: 720 }), { x: 320, y: 72, width: 640, height: 576 });
});

test('dragging a side of a crop moves that side only, and the middle moves all of it', () => {
  const crop = { x: 0.2, y: 0.2, width: 0.6, height: 0.6 };
  assert.deepEqual(round(recropped(crop, [-1, 0], 0.1, 0.3)), { x: 0.3, y: 0.2, width: 0.5, height: 0.6 });
  assert.deepEqual(round(recropped(crop, [1, 1], 0.1, -0.1)), { x: 0.2, y: 0.2, width: 0.7, height: 0.5 });
  assert.deepEqual(round(recropped(crop, [0, -1], 0.1, -0.1)), { x: 0.2, y: 0.1, width: 0.6, height: 0.7 });
  assert.deepEqual(round(recropped(crop, [0, 0], 0.1, -0.1)), { x: 0.3, y: 0.1, width: 0.6, height: 0.6 });
});

test('a crop stays in the picture, and something is left of it', () => {
  const crop = { x: 0.2, y: 0.2, width: 0.6, height: 0.6 };
  assert.deepEqual(round(recropped(crop, [-1, -1], -5, -5)), { x: 0, y: 0, width: 0.8, height: 0.8 });
  assert.deepEqual(round(recropped(crop, [1, 1], 5, 5)), { x: 0.2, y: 0.2, width: 0.8, height: 0.8 });
  assert.deepEqual(round(recropped(crop, [-1, 1], 5, -5)), { x: 0.75, y: 0.2, width: 0.05, height: 0.05 });
  assert.deepEqual(round(recropped(crop, [0, 0], 5, -5)), { x: 0.4, y: 0, width: 0.6, height: 0.6 });
});

// A picture with black around the part from x, y. The black of a film is not quite black.
function barred(width, height, box, color = [120, 90, 60]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const inside = x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height;
      data.set([...(inside ? color : [(x * 7 + y) % 14, 6, 9]), 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

test('black bars are found on any side', () => {
  const near = (found, wanted) => Object.keys(wanted).forEach((name) => assert.ok(Math.abs(found[name] - wanted[name]) <= 0.025, JSON.stringify(found)));
  near(withoutBars(barred(320, 180, { x: 0, y: 22, width: 320, height: 136 })), { x: 0, y: 0.122, width: 1, height: 0.756 });
  near(withoutBars(barred(320, 180, { x: 110, y: 0, width: 100, height: 180 })), { x: 0.344, y: 0, width: 0.3125, height: 1 });
  near(withoutBars(barred(320, 180, { x: 40, y: 0, width: 200, height: 90 })), { x: 0.125, y: 0, width: 0.625, height: 0.5 });
});

test('no bars, or nothing but black, is not cropped', () => {
  assert.equal(withoutBars(barred(320, 180, { x: 0, y: 0, width: 320, height: 180 })), null);
  assert.equal(withoutBars(barred(320, 180, { x: 0, y: 0, width: 0, height: 0 })), null);
});
