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

if (typeof module !== 'undefined') module.exports = { boxOf, CENTER, coverOf, FRAME, moved, resized, toNV12 };
