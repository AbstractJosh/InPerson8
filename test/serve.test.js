const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { partOf, serve } = require('../src/serve');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inperson8-'));
const ten = path.join(dir, 'ten.mp4');
fs.writeFileSync(ten, Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]));
const bytesOf = async (response) => [...new Uint8Array(await response.arrayBuffer())];

test('which bytes a player asks for', () => {
  for (const [range, from, to] of [[null, 0, 9], ['bytes=0-', 0, 9], ['bytes=5-7', 5, 7], ['bytes=5-99', 5, 9], ['bytes=9-9', 9, 9]]) assert.deepEqual(partOf(range, 10), { from, to }, range);
  for (const range of ['bytes=10-', 'bytes=7-5', 'bytes=-', 'nonsense']) assert.equal(partOf(range, 10), null, range);
  assert.equal(partOf(null, 0), null);
});

test('a whole file, and a part of it', async () => {
  const whole = serve(ten, null);
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get('access-control-allow-origin'), '*'); // else its pictures cannot be read back
  assert.deepEqual(await bytesOf(whole), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

  const part = serve(ten, 'bytes=5-7');
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), 'bytes 5-7/10');
  assert.equal(part.headers.get('content-length'), '3');
  assert.deepEqual(await bytesOf(part), [5, 6, 7]);
});

test('nothing there', () => {
  assert.equal(serve(ten, 'bytes=10-').status, 416);
  assert.equal(serve(path.join(dir, 'none.mp4'), null).status, 404);
  assert.equal(serve(dir, null).status, 404);
});

test('a player that jumps stops reading halfway, many times, without harm', async () => {
  const large = path.join(dir, 'large.mp4');
  fs.writeFileSync(large, Buffer.alloc(5e6, 1));
  const problems = [];
  const note = (error) => problems.push(error);
  process.on('uncaughtException', note);
  await Promise.all(Array.from({ length: 50 }, async (_, n) => {
    const reader = serve(large, `bytes=${n * 1000}-`).body.getReader();
    if (n % 2) await reader.read();
    await reader.cancel();
  }));
  await new Promise((resolve) => setTimeout(resolve, 100));
  process.off('uncaughtException', note);
  assert.deepEqual(problems, []);
  fs.rmSync(large); // Windows refuses this while something still has it open
});
