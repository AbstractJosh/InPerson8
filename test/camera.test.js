const test = require('node:test');
const assert = require('node:assert/strict');
const koffi = require('koffi');
const { createObsCamera, layout } = require('../src/camera');

// Never the name of the real one: a call may be using that.
let count = 0;
const small = () => ({ name: `InPerson8Test${process.pid}-${++count}`, width: 4, height: 2 });
const frame = (value) => new Uint8Array(12).fill(value);

// Reads what the camera wrote, the way another program does.
function memory(name, size) {
  const kernel = koffi.load('kernel32.dll');
  const handle = kernel.func('intptr_t __stdcall OpenFileMappingW(uint32_t access, int inherit, str16 name)')(4, 0, name);
  const view = kernel.func('intptr_t __stdcall MapViewOfFile(intptr_t mapping, uint32_t access, uint32_t high, uint32_t low, size_t size)')(handle, 4, 0, 0, 0);
  const bytes = Buffer.alloc(size);
  kernel.func('void __stdcall RtlMoveMemory(uint8_t *to, intptr_t from, size_t size)')(bytes, view, size);
  kernel.func('int __stdcall UnmapViewOfFile(intptr_t view)')(view);
  kernel.func('int __stdcall CloseHandle(intptr_t handle)')(handle);
  return bytes;
}

test('the memory is laid out as OBS does it', () => {
  const { header, at, size } = layout(1280, 720, 30);
  assert.deepEqual(at, [96, 1382528, 2764960]);
  assert.equal(size, 4147392);
  assert.equal(header.length, 80);
  assert.deepEqual([8, 12, 16, 20, 24, 28, 32].map((byte) => header.readUInt32LE(byte)), [1, ...at, 0, 1280, 720]);
  assert.equal(header.readBigUInt64LE(40), 333333n);
});

test('a frame lands in its slot', () => {
  const options = small();
  const { at, size } = layout(4, 2, 30);
  const camera = createObsCamera(options);
  camera.start();
  camera.frame(frame(7));
  const first = memory(options.name, size);
  assert.deepEqual([...first.subarray(at[1] + 32, at[1] + 44)], Array(12).fill(7));
  assert.ok(first.readBigUInt64LE(at[1]) > 0n);
  assert.deepEqual([0, 4, 8].map((byte) => first.readUInt32LE(byte)), [1, 1, 2]);

  camera.frame(frame(8));
  camera.frame(frame(9));
  const third = memory(options.name, size);
  camera.stop();
  assert.deepEqual([1, 2, 0].map((slot) => third[at[slot] + 32]), [7, 8, 9]);
  assert.equal(third.readUInt32LE(4), 3);
});

test('what is no frame is ignored', () => {
  const options = small();
  const camera = createObsCamera(options);
  camera.frame(frame(1)); // not on yet
  camera.start();
  for (const wrong of [new Uint8Array(11), new Uint8Array(13), 'text', null, undefined, { length: 12 }]) camera.frame(wrong);
  const bytes = memory(options.name, layout(4, 2, 30).size);
  camera.stop();
  camera.frame(frame(1)); // off again
  assert.deepEqual([0, 4, 8].map((byte) => bytes.readUInt32LE(byte)), [0, 0, 1]);
});

test('only one program can have the camera', () => {
  const options = small();
  const [obs, camera] = [createObsCamera(options), createObsCamera(options)];
  obs.start();
  assert.throws(() => camera.start(), { message: 'OBS is using its virtual camera. Stop it in OBS and try again' });
  assert.equal(camera.on(), false);
  obs.stop();
  camera.start();
  assert.equal(camera.on(), true);
  camera.stop();
});

test('turning it on or off twice does nothing more', () => {
  const camera = createObsCamera(small());
  camera.stop();
  assert.equal(camera.on(), false);
  camera.start();
  camera.start();
  assert.equal(camera.on(), true);
  camera.stop();
  camera.stop();
  assert.equal(camera.on(), false);
});
