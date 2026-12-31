// The picture that goes to the camera, without anything on screen: where a video goes in it, and how other apps want it.
const FRAME = { width: 1280, height: 720 };
const CENTER = { x: 0.5, y: 0.5, size: 0.5 }; // the middle of a video, and the box it fits in, as parts of the frame

const within = (value, low, high) => Math.min(Math.max(value, low), high);

// Where a video goes. It keeps its shape.
function boxOf({ x, y, size }, { width, height }) {
  const scale = Math.min(FRAME.width * size / width, FRAME.height * size / height);
  return { x: FRAME.width * x - width * scale / 2, y: FRAME.height * y - height * scale / 2, width: width * scale, height: height * scale };
}

// The part of the webcam's picture that fills the frame.
function coverOf({ width, height }) {
  const scale = Math.max(FRAME.width / width, FRAME.height / height);
  const [wide, high] = [FRAME.width / scale, FRAME.height / scale];
  return { x: (width - wide) / 2, y: (height - high) / 2, width: wide, height: high };
}

// `right` and `down` are parts of the frame. At least a quarter of the video stays in it.
const moved = (place, right, down) => ({ ...place, x: within(place.x + right, 0, 1), y: within(place.y + down, 0, 1) });
const resized = (place, times) => ({ ...place, size: within(place.size * times, 0.1, 1) });

// ---- Cropping: the part of a picture that is used, as parts of its width and height ----

const WHOLE = { x: 0, y: 0, width: 1, height: 1 };

// That part in pixels.
const cropOf = ({ x, y, width: wide, height: high } = WHOLE, { width, height }) => ({ x: x * width, y: y * height, width: wide * width, height: high * height });

// Moves the left or top side (-1), the right or bottom side (1), or both (0). At least a twentieth of the picture is left.
function slide(from, length, side, by) {
  if (side < 0) {
    const to = within(from + by, 0, from + length - 0.05);
    return [to, from + length - to];
  }
  return side > 0 ? [from, within(length + by, 0.05, 1 - from)] : [within(from + by, 0, 1 - length), length];
}

function recropped({ x, y, width, height }, [across, down], right, low) {
  const [left, wide] = slide(x, width, across, across || !down ? right : 0);
  const [top, high] = slide(y, height, down, down || !across ? low : 0);
  return { x: left, y: top, width: wide, height: high };
}

// The crop that takes away the black bars around a picture, or null when it has none.
function withoutBars({ data, width, height }) {
  const isLit = (x, y) => {
    const at = (y * width + x) * 4;
    return Math.max(data[at], data[at + 1], data[at + 2]) > 32;
  };
  // Whether a line is part of the picture. A few lit pixels can be noise.
  const row = (y) => { let lit = 0; for (let x = 0; x < width; x++) lit += isLit(x, y); return lit > width / 100; };
  const column = (x) => { let lit = 0; for (let y = 0; y < height; y++) lit += isLit(x, y); return lit > height / 100; };
  const range = (length, isPicture) => {
    let [from, to] = [0, length];
    while (from < to && !isPicture(from)) from++;
    while (to > from && !isPicture(to - 1)) to--;
    return [from && from + 2, to < length ? to - 2 : to]; // the edge of a bar is not sharp
  };
  const [[left, right], [top, bottom]] = [range(width, column), range(height, row)];
  if (right - left < width / 20 || bottom - top < height / 20 || (right - left === width && bottom - top === height)) return null;
  return { x: left / width, y: top / height, width: (right - left) / width, height: (bottom - top) / height };
}

// From red, green, blue and alpha to NV12: the brightness of every pixel, then the color of every second one in every second row.
function toNV12(pixels, width, height, out) {
  const colors = new Uint32Array(pixels.buffer, pixels.byteOffset, width * height); // four bytes at once is much faster
  let at = 0;
  for (; at < colors.length; at++) {
    const color = colors[at];
    out[at] = (66 * (color & 255) + 129 * (color >> 8 & 255) + 25 * (color >> 16 & 255) + 4224) >> 8;
  }
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const color = colors[y * width + x];
      const [red, green, blue] = [color & 255, color >> 8 & 255, color >> 16 & 255];
      out[at++] = (-38 * red - 74 * green + 112 * blue + 32896) >> 8;
      out[at++] = (112 * red - 94 * green - 18 * blue + 32896) >> 8;
    }
  }
}

// ---- Green screens ----

// How blue and how red a pixel is, without its brightness: both are 0 for grey. Shadows on a green screen change these the least.
const bluenessOf = (red, green, blue) => -0.148 * red - 0.291 * green + 0.439 * blue;
const rednessOf = (red, green, blue) => 0.439 * red - 0.368 * green - 0.071 * blue;

// The green along the edges of a picture, or null when there is not enough of it. The bottom does not count: that is where people stand.
// It is `sure` when it is the green of a screen. Grass has less blue in it.
// ponytail: one moment and green only. A video that starts with something else needs a way to pick the color.
function backdropOf({ data, width, height }) {
  const edge = Math.ceil(width * 0.04);
  let [all, found, blueness, redness] = [0, 0, 0, 0];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (y >= edge && x === edge) x = width - edge; // over to the right edge
      const at = (y * width + x) * 4;
      const [red, green, blue] = [data[at], data[at + 1], data[at + 2]];
      all++;
      if (green < 50 || green < red * 1.2 || green < blue * 1.2) continue;
      found++;
      blueness += bluenessOf(red, green, blue);
      redness += rednessOf(red, green, blue);
    }
  }
  if (found < all / 2) return null;
  const color = { blueness: blueness / found, redness: redness / found };
  return { color, sure: color.redness < -20 && color.redness < color.blueness };
}

// Makes everything in the color of the backdrop transparent, in the pixels themselves.
function cutOut(pixels, { blueness, redness }) {
  const strength = Math.hypot(blueness, redness); // how far the backdrop is from grey
  const [gone, kept] = [strength * 0.45, strength * 0.75]; // in between is for edges, hair and smoke
  for (let at = 0; at < pixels.length; at += 4) {
    const [red, green, blue] = [pixels[at], pixels[at + 1], pixels[at + 2]];
    let [blueOf, redOf] = [bluenessOf(red, green, blue), rednessOf(red, green, blue)];
    const along = (blueOf * blueness + redOf * redness) / strength;
    if (along > strength) { // a lighter spot of the same green
      blueOf *= strength / along;
      redOf *= strength / along;
    }
    const away = Math.sqrt((blueOf - blueness) ** 2 + (redOf - redness) ** 2);
    if (away >= strength) continue;
    if (away < kept) pixels[at + 3] = away <= gone ? 0 : pixels[at + 3] * (away - gone) / (kept - gone);
    pixels[at + 1] = Math.min(green, Math.max(red, blue)); // the green light on what stands in front of it
  }
}

if (typeof module !== 'undefined') module.exports = { backdropOf, boxOf, CENTER, coverOf, cropOf, cutOut, FRAME, moved, recropped, resized, toNV12, withoutBars };
