const test = require('node:test');
const assert = require('node:assert/strict');
const { stretch } = require('../ui/pitch');

const RATE = 48000;
const samples = (seconds, at) => Float32Array.from({ length: seconds * RATE }, (_, i) => at(i / RATE));
const tone = (hertz, seconds = 1) => samples(seconds, (time) => 0.5 * Math.sin(2 * Math.PI * hertz * time));
const rateOf = (semitones) => 2 ** (semitones / 12);
const SHIFTS = [-12, -5, 1, 7, 12];

// How often it goes up through zero in a second, away from the ends.
function pitchOf(sound) {
  const ups = [];
  for (let i = 4800; i < sound.length - 4800; i++) if (sound[i - 1] < 0 && sound[i] >= 0) ups.push(i - sound[i] / (sound[i] - sound[i - 1]));
  return (ups.length - 1) * RATE / (ups.at(-1) - ups[0]);
}
const loudest = (sound) => sound.reduce((most, level) => Math.max(most, Math.abs(level)), 0);

test('a stretched sound is that much longer, with the same pitch and loudness', () => {
  for (const semitones of SHIFTS) {
    const [stretched] = stretch([tone(440)], 0, RATE, rateOf(semitones));
    assert.equal(stretched.length, Math.ceil(RATE * rateOf(semitones)));
    assert.ok(Math.abs(pitchOf(stretched) - 440) < 2, `${semitones}: ${pitchOf(stretched)} Hz`);
    assert.ok(Math.abs(loudest(stretched) - 0.5) < 0.03, `${semitones}: ${loudest(stretched)}`);
    for (let i = 4800; i < stretched.length - 4800; i += 960) assert.ok(loudest(stretched.subarray(i, i + 960)) > 0.45, `${semitones}: quieter at ${i}`);
  }
});

test('low voices keep their pitch too', () => {
  for (const semitones of SHIFTS) assert.ok(Math.abs(pitchOf(stretch([tone(70, 2)], 0, 2 * RATE, rateOf(semitones))[0]) - 70) < 1);
});

test('what happens in a sound stays in its place', () => {
  const click = samples(2, (time) => (time >= 1.5 && time < 1.502 ? 1 : 0));
  for (const semitones of SHIFTS) {
    const rate = rateOf(semitones);
    const [stretched] = stretch([click], RATE, 2 * RATE, rate); // only the second half, so it comes at 0.5
    const at = stretched.indexOf(loudest(stretched)) / RATE / rate;
    assert.ok(Math.abs(at - 0.5) < 0.03, `${semitones}: ${at}`);
  }
});

test('both sides of a stereo sound are cut in the same places', () => {
  const left = samples(1, (time) => Math.sin(900 * time) * Math.sin(5000 * time));
  const [a, b] = stretch([left, left.map((level) => level / -2)], 0, RATE, 1.5);
  for (let i = 0; i < a.length; i += 7) assert.ok(Math.abs(a[i] + 2 * b[i]) < 1e-5);
});

test('silence stays silent, and very short pieces work', () => {
  assert.equal(loudest(stretch([new Float32Array(RATE)], 0, RATE, 2)[0]), 0);
  for (const semitones of SHIFTS) {
    const [short] = stretch([tone(440)], 1000, 1480, rateOf(semitones));
    assert.equal(short.length, Math.ceil(480 * rateOf(semitones)));
    assert.ok(short.every(Number.isFinite) && loudest(short) > 0.3);
  }
});
