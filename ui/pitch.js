// Makes a sound longer or shorter without changing its pitch. Played that much faster or slower, it has its old length and a new pitch.
// It takes overlapping pieces of the sound and moves each a little, to where its waves line up with the piece before it (WSOLA).
const HALF = 960; // samples, 20 ms: half a piece, which is how far pieces overlap
const SLACK = 480; // how far a piece may move, which has to cover one wave of the lowest voices
const ROUGH = 8; // samples in one step of the first, rough search
const SPARE = HALF * 6; // read on both sides of the part, so that pieces at its ends are whole

const FADE = Float32Array.from({ length: HALF * 2 }, (_, i) => Math.sin((i + 0.5) / (HALF * 2) * Math.PI) ** 2); // two that overlap add up to 1

// How alike the sound is at two places, over half a piece.
function likeness(sound, a, b, length, step) {
  let both = 0;
  let energy = 1e-9;
  for (let i = 0; i < length; i += step) {
    both += sound[a + i] * sound[b + i];
    energy += sound[b + i] ** 2;
  }
  return both / Math.sqrt(energy);
}

// The place within `reach` of `near` that is most like the one at `like`. When nothing is, that is `near` itself.
function mostAlike(sound, like, near, reach, length, step) {
  let best = near;
  let most = likeness(sound, like, near, length, step);
  for (let at = near - reach; at <= near + reach; at++) {
    const alike = likeness(sound, like, at, length, step);
    if (alike > most) [best, most] = [at, alike];
  }
  return best;
}

// Samples `from` to `to` of every channel, `rate` times as long.
function stretch(channels, from, to, rate) {
  const sounds = channels.map((samples) => {
    const part = new Float32Array(to - from + SPARE * 2);
    part.set(samples.subarray(Math.max(0, from - SPARE), to + SPARE), Math.max(0, SPARE - from));
    return part;
  });
  const mono = sounds[0].map((_, i) => sounds.reduce((sum, sound) => sum + sound[i], 0));
  const rough = Float32Array.from({ length: Math.floor(mono.length / ROUGH) }, (_, block) => {
    let sum = 0;
    for (let i = block * ROUGH; i < (block + 1) * ROUGH; i++) sum += mono[i];
    return sum;
  });

  const length = Math.ceil((to - from) * rate);
  const stretched = channels.map(() => new Float32Array(length));
  let at = 0;
  for (let start = -HALF; start < length; start += HALF) {
    const near = SPARE - HALF + Math.round((start + HALF) / rate); // the middle of the piece keeps its time
    if (start < 0) {
      at = near;
    } else {
      const next = at + HALF; // what would follow on by itself
      const close = mostAlike(rough, Math.round(next / ROUGH), Math.round(near / ROUGH), SLACK / ROUGH, HALF / ROUGH, 1) * ROUGH;
      at = mostAlike(mono, next, close, ROUGH, HALF, 2);
    }
    sounds.forEach((sound, channel) => {
      const output = stretched[channel];
      for (let i = Math.max(0, -start); i < Math.min(HALF * 2, length - start); i++) output[start + i] += sound[at + i] * FADE[i];
    });
  }
  return stretched;
}

if (typeof module !== 'undefined') module.exports = { stretch };
