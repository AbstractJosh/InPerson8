const test = require('node:test');
const assert = require('node:assert/strict');
const picture = require('../ui/picture');

// A page with just enough in it, and webcams that take as long to open as the test wants.
const pixels = new Uint8ClampedArray(picture.FRAME.width * picture.FRAME.height * 4);
const canvas = { getContext: () => ({ canvas: {}, fillRect() {}, drawImage() {}, getImageData: () => ({ data: pixels }) }) };
const opened = []; // the streams, in the order in which they opened
const waiting = {}; // device id -> { open, fail }
const getUserMedia = ({ video: { deviceId: { exact } } }) => new Promise((resolve, reject) => {
  waiting[exact] = {
    open() {
      const track = { live: true, stop() { this.live = false; }, addEventListener() {} };
      const stream = { id: exact, track, getTracks: () => [track], getVideoTracks: () => [track] };
      opened.push(stream);
      resolve(stream);
    },
    fail: (name) => reject(Object.assign(new Error('no'), { name })),
  };
});
Object.assign(globalThis, picture, { document: { createElement: (name) => (name === 'video' ? { readyState: 0, play: async () => {} } : canvas) } });
Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: { getUserMedia } } });
const { createCamera } = require('../ui/camera');

function cameraOf() {
  opened.length = 0;
  const begun = [];
  const camera = createCamera({ canvas, onFrame() {}, onLost() {} });
  return { camera, begun, start: (id) => camera.start(id, async () => { begun.push(id); }) };
}
const live = () => opened.filter(({ track }) => track.live).map(({ id }) => id);

test('the camera goes on once the webcam is open, and off closes it', async () => {
  const { camera, begun, start } = cameraOf();
  const starting = start('A');
  assert.equal(camera.isOn(), false);
  waiting.A.open();
  assert.equal(await starting, true);
  assert.deepEqual([camera.isOn(), live(), begun], [true, ['A'], ['A']]);
  camera.stop();
  assert.deepEqual([camera.isOn(), live()], [false, []]);
});

test('of two webcams chosen quickly, only the last one stays open', async () => {
  for (const order of [['B', 'C'], ['C', 'B']]) {
    const { camera, start } = cameraOf();
    const both = [start('B'), start('C')];
    for (const id of order) waiting[id].open();
    assert.deepEqual(await Promise.all(both), [false, true]);
    assert.deepEqual([camera.isOn(), live()], [true, ['C']], order.join());
    camera.stop();
    assert.deepEqual(live(), []);
  }
});

test('a webcam that opens after the user chose none never comes into the picture', async () => {
  const { camera, start } = cameraOf();
  const late = start('A');
  assert.equal(await start(''), true);
  waiting.A.open();
  assert.equal(await late, false);
  assert.deepEqual([camera.isOn(), live()], [true, []]);
  camera.stop();
});

test('a webcam that opens after the camera went off closes again, and nothing goes on', async () => {
  const { camera, begun, start } = cameraOf();
  const late = start('A');
  camera.stop();
  waiting.A.open();
  assert.equal(await late, false);
  assert.deepEqual([camera.isOn(), live(), begun], [false, [], []]);
});

test('only the webcam that is still wanted may fail', async () => {
  const { camera, start } = cameraOf();
  const [old, now] = [start('A'), start('B')];
  waiting.A.fail('NotReadableError');
  assert.equal(await old, false);
  waiting.B.fail('NotReadableError');
  await assert.rejects(now, { name: 'NotReadableError' });
  camera.stop();
});
