const test = require('node:test');
const assert = require('node:assert/strict');
const { wavOf } = require('../ui/files');

test('a WAV says what is in it', () => {
  const bytes = Buffer.from(wavOf([Float32Array.of(1, -1, 0), Float32Array.of(2, -2, 0)], 48000)); // 2 is too loud for a WAV
  assert.equal(bytes.length, 56);
  assert.equal(bytes.toString('latin1', 0, 4) + bytes.toString('latin1', 8, 16) + bytes.toString('latin1', 36, 40), 'RIFFWAVEfmt data');
  assert.deepEqual([4, 16, 24, 28, 40].map((at) => bytes.readUInt32LE(at)), [48, 16, 48000, 192000, 12]);
  assert.deepEqual([20, 22, 32, 34].map((at) => bytes.readUInt16LE(at)), [1, 2, 4, 16]);
  assert.deepEqual([44, 46, 48, 50, 52, 54].map((at) => bytes.readInt16LE(at)), [32767, 32767, -32768, -32768, 0, 0]);
});

test('a WAV can be longer than its sound, with silence at the end', () => {
  const bytes = Buffer.from(wavOf([Float32Array.of(1, 1)], 8000, 5));
  assert.equal(bytes.length, 44 + 10);
  assert.deepEqual([44, 46, 48, 50, 52].map((at) => bytes.readInt16LE(at)), [32767, 32767, 0, 0, 0]);
});
