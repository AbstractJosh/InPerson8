const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { around, bytesFor, createYoutube, videoIn, pieceOf } = require('../src/youtube');

const ID = 'aqz-KE-bpKQ';
const ADDRESS = 'https://rr1.googlevideo.com/videoplayback?id=1';
const PICTURE = 'https://rr1.googlevideo.com/videoplayback?id=2';
const both = (more = {}) => ({ id: ID, title: 'A film', channel: 'Blender', duration: 200, requested_formats: [{ vcodec: 'avc1.4D401F', acodec: 'none', url: PICTURE, http_headers: {} }, { vcodec: 'none', acodec: 'mp4a.40.2', url: ADDRESS, http_headers: {} }], ...more });

// An M4A file as YouTube makes them: what describes the sound, the table, then ten seconds of sound in every block.
function audioFile({ blocks = 20, size = 100, version = 0, seconds = 10 } = {}) {
  const box = (type, body) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length + 8);
    head.write(type, 4, 'latin1');
    return Buffer.concat([head, body]);
  };
  const wide = version === 1;
  const table = Buffer.alloc((wide ? 32 : 24) + blocks * 12);
  table[0] = version;
  table.writeUInt32BE(1000, 8); // a thousand units a second
  table.writeUInt16BE(blocks, wide ? 30 : 22);
  for (let block = 0; block < blocks; block++) {
    const at = (wide ? 32 : 24) + block * 12;
    table.writeUInt32BE(size, at);
    table.writeUInt32BE(seconds * 1000, at + 4);
  }
  const init = Buffer.concat([box('ftyp', Buffer.alloc(8)), box('moov', Buffer.alloc(40))]);
  return { init, bytes: Buffer.concat([init, box('sidx', table), ...Array.from({ length: blocks }, (_, block) => Buffer.alloc(size, block + 1))]) };
}

// Stands in for yt-dlp and for YouTube's servers.
function setup({ seconds = 200, answers = [], file = audioFile().bytes, picture = null, refuse = 0 } = {}) {
  const ran = [];
  const asked = []; // the bytes of every download
  const youtube = createYoutube({
    dir: fs.mkdtempSync(path.join(os.tmpdir(), 'inperson8-')),
    run: async (name, args) => {
      ran.push(args);
      const answer = answers.shift() ?? { id: ID, title: 'A film', channel: 'Blender', duration: seconds, url: ADDRESS, http_headers: {} };
      if (answer instanceof Error) throw answer;
      return JSON.stringify(answer);
    },
    fetch: async (url, { headers }) => {
      if (refuse instanceof Error) throw refuse;
      if (refuse-- > 0) return new Response('', { status: 403 });
      const [, first, last] = /^bytes=(\d+)-(\d+)$/.exec(headers.Range);
      asked.push([+first, +last]);
      return new Response((url === PICTURE ? picture : file).subarray(+first, +last + 1), { status: 206 });
    },
  });
  return { youtube, ran, asked };
}

test('a link to a video is recognised, and a search is not', () => {
  for (const link of [`https://www.youtube.com/watch?v=${ID}&t=42s`, `youtube.com/watch?v=${ID}`, `https://youtu.be/${ID}?si=abc`, `https://m.youtube.com/shorts/${ID}`, `https://music.youtube.com/watch?v=${ID}&list=RD`, ` https://youtube.com/live/${ID} `]) {
    assert.equal(videoIn(link), ID, link);
  }
  for (const text of ['vine boom', 'boom', '--exec calc', `https://example.com/watch?v=${ID}`, ID]) assert.equal(videoIn(text), null, text);
  for (const link of ['https://www.youtube.com/@blender', 'https://youtube.com/watch?v=--exec', 'https://youtu.be/']) assert.throws(() => videoIn(link), /not go to a video/, link);
});

test('the part is 30 seconds around the pin, less at the ends, and all of a video of a minute or less', () => {
  assert.deepEqual(around(100, 200), { from: 70, to: 130 });
  assert.deepEqual(around(10, 200), { from: 0, to: 40 });
  assert.deepEqual(around(195, 200), { from: 165, to: 200 });
  assert.deepEqual(around(31, 61), { from: 1, to: 61 });
  assert.deepEqual(around(null, 60), { from: 0, to: Infinity });
  assert.throws(() => around(null, 61), /pin/i);
  assert.throws(() => around(-1, 200), /pin/i);
  assert.throws(() => around(201, 200), /pin/i);
});

test('the table in the file says which bytes hold those seconds', () => {
  for (const version of [0, 1]) {
    const { init, bytes } = audioFile({ version });
    const data = bytes.length - 20 * 100;
    assert.deepEqual(bytesFor(bytes, 70, 130), { init: init.length, first: data + 700, last: data + 1299, start: 70, end: 130 });
    assert.deepEqual(bytesFor(bytes, 75, 81), { init: init.length, first: data + 700, last: data + 899, start: 70, end: 90 });
    assert.deepEqual(bytesFor(bytes, 0, Infinity), { init: init.length, first: data, last: data + 1999, start: 0, end: 200 });
  }
  assert.throws(() => bytesFor(Buffer.from('not audio, but long enough to look at'), 0, 1), /sound/);
});

test('a part has the description of the sound, only the blocks it needs, and the place of the pin', async () => {
  const { youtube } = setup();
  const part = await youtube.part(ID, 95);
  const { init } = audioFile();
  assert.deepEqual([part.in, part.out, part.pin], [5, 65, 30]); // from 65 to 125, in blocks that start at 60
  assert.deepEqual(part.bytes.subarray(0, init.length), init);
  assert.deepEqual([...new Set(part.bytes.subarray(init.length))], [7, 8, 9, 10, 11, 12, 13]);
  assert.equal((await youtube.part(ID, 10)).pin, 10);
  const whole = await setup({ seconds: 60, file: audioFile({ blocks: 6 }).bytes }).youtube.part(ID, null);
  assert.deepEqual([whole.in, whole.out, whole.pin], [0, Infinity, 0]);
});

test('what the user types is only ever text to search for', async () => {
  const { youtube, ran } = setup({ answers: [{ entries: [
    { id: ID, title: 'Boom', channel: 'Goose', duration: 4 }, { id: 'live-stream', title: 'Live', channel: 'Goose', duration: null, live_status: 'is_live' }, { id: '--exec', title: 'Odd', duration: 4 },
  ] }] });
  assert.deepEqual(await youtube.search(' --exec calc '), [{ id: ID, title: 'Boom', channel: 'Goose', seconds: 4 }]);
  assert.deepEqual(ran[0].slice(-2), ['--', 'ytsearch12:--exec calc']);
  assert.ok(ran[0].includes('--ignore-config'));
  await assert.rejects(youtube.part('--exec', 1), /video/);
  assert.equal(ran.length, 1);
});

test('a pasted link is looked up once, also when the user then listens to it', async () => {
  const { youtube, ran } = setup();
  assert.deepEqual(await youtube.search(`https://youtu.be/${ID}`), [{ id: ID, title: 'A film', channel: 'Blender', seconds: 200 }]);
  assert.deepEqual(await youtube.listen(ID), { sound: ADDRESS, picture: null });
  assert.equal(ran.length, 1);
});

test('when the quick way fails, yt-dlp is updated once and the thorough way follows', async () => {
  const refused = Object.assign(new Error('failed'), { stderr: "ERROR: [youtube] aqz-KE-bpKQ: Sign in to confirm you're not a bot. Use --cookies" });
  const { youtube, ran } = setup({ answers: [refused, {}, undefined, refused, refused] });
  assert.deepEqual(await youtube.listen(ID), { sound: ADDRESS, picture: null });
  assert.deepEqual(ran.map((args) => args.includes('-U')), [false, true, false]);
  assert.ok(ran[2].some((arg) => arg.startsWith('quickjs:')));
  await assert.rejects(youtube.listen('jNQXAC9IVRw'), { message: "YouTube did not give this: Sign in to confirm you're not a bot" });
  assert.equal(ran.length, 5); // no second update
});

// YouTube refuses some addresses for no visible reason. A new one from the quick way is five times as fast as the thorough way.
test('for an address that YouTube refuses there is a new one, first the quick way and then the thorough way', async () => {
  const how = (args) => (args.includes('-U') ? 'update' : args.some((arg) => arg.startsWith('quickjs:')) ? 'thorough' : 'quick');
  for (const [refuse, ways] of [[0, ['quick']], [1, ['quick', 'quick']], [2, ['quick', 'quick', 'update', 'thorough']]]) {
    const { youtube, ran } = setup({ refuse });
    assert.equal((await youtube.part(ID, 100)).pin, 30);
    assert.deepEqual(ran.map(how), ways);
  }
  await assert.rejects(setup({ refuse: 9 }).youtube.part(ID, 100), /refused/);
  const { youtube, ran } = setup();
  for (const attempt of [0, 0, 1, 2]) assert.deepEqual(await youtube.listen(ID, attempt), { sound: ADDRESS, picture: null });
  assert.deepEqual(ran.map(how), ['quick', 'quick', 'update', 'thorough']);
});

test('a connection that drops during the download is called that', async () => {
  const { youtube } = setup({ refuse: new TypeError('fetch failed') });
  await assert.rejects(youtube.part(ID, 100), /internet/);
});

test('sound comes only from YouTube, and no connection is called that', async () => {
  const elsewhere = { id: ID, title: 'A film', duration: 200, url: 'https://googlevideo.com.example.com/x' };
  await assert.rejects(setup({ answers: [elsewhere, {}, elsewhere] }).youtube.listen(ID), /no sound/);
  const offline = Object.assign(new Error('failed'), { stderr: 'ERROR: Unable to download API page: [Errno 11001] getaddrinfo failed' });
  await assert.rejects(setup({ answers: [offline] }).youtube.search('boom'), /internet/);
});

test('the tools are used only when they are the ones that were released', async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'inperson8-')), 'tools');
  const good = Buffer.from('a tool');
  const tools = ['yt-dlp.exe', 'qjs.exe'].map((file) => ({ file, url: `https://github.com/${file}`, size: good.length, sha256: crypto.createHash('sha256').update(good).digest('hex') }));
  let served = Buffer.from('b tool');
  const youtube = createYoutube({ dir, tools, fetch: async () => new Response(served) });
  assert.equal(youtube.ready(), false);
  await assert.rejects(youtube.getTools(() => {}), /damaged/);
  assert.equal(youtube.ready(), false);
  assert.deepEqual(fs.readdirSync(dir), []);
  served = good;
  const percents = [];
  await Promise.all([youtube.getTools((percent) => percents.push(percent)), youtube.getTools(() => {})]);
  assert.equal(youtube.ready(), true);
  assert.equal(percents.at(-1), 100);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['qjs.exe', 'yt-dlp.exe']);
});

test('a video has an address for its picture too, and only from YouTube', async () => {
  const { youtube, ran } = setup({ answers: [both()] });
  assert.deepEqual(await youtube.listen(ID), { sound: ADDRESS, picture: PICTURE });
  assert.match(ran[0][ran[0].indexOf('-f') + 1], /^bv\[vcodec\^=avc1\].*\+/);
  const elsewhere = both();
  elsewhere.requested_formats[0].url = 'https://googlevideo.com.example.com/x';
  assert.deepEqual(await setup({ answers: [elsewhere] }).youtube.listen(ID), { sound: ADDRESS, picture: null });
});

test('the picture of a part covers all of its sound, and says how far apart their times are', async () => {
  // Blocks of sound are ten seconds long here, those of the picture four and a bit.
  const picture = audioFile({ blocks: 50, size: 30, seconds: 4.1 });
  const part = await setup({ answers: [both()], picture: picture.bytes }).youtube.part(ID, 95, true);
  assert.deepEqual([part.in, part.out, part.pin, part.shift], [5, 65, 30, 60]); // the sound starts at 60, and the picture keeps its own times
  assert.deepEqual(part.picture.subarray(0, picture.init.length), picture.init);
  const blocks = [...new Set(part.picture.subarray(picture.init.length))];
  assert.ok((blocks[0] - 1) * 4.1 <= 60 && blocks.at(-1) * 4.1 >= 130, blocks.join());
  assert.equal((await setup({ answers: [both()], picture: picture.bytes }).youtube.part(ID, 95)).picture, undefined); // not downloaded for a sound
  await assert.rejects(setup().youtube.part(ID, 95, true), /no picture/);
});

// It took 39 seconds for 19 MB at once, and one second for 10 MB.
test('a large picture is asked for in pieces, because YouTube slows down for more', async () => {
  const picture = audioFile({ blocks: 5, size: 4e6 });
  const { youtube, asked } = setup({ seconds: 50, answers: [both({ duration: 50 })], picture: picture.bytes });
  const part = await youtube.part(ID, null, true);
  assert.ok(part.picture.equals(Buffer.concat([picture.init, picture.bytes.subarray(-20e6)])));
  assert.ok(asked.every(([first, last]) => last - first < 10e6), JSON.stringify(asked));
});

test('the player asks for a piece too, not for all that is left', () => {
  assert.equal(pieceOf('bytes=0-'), 'bytes=0-7999999');
  assert.equal(pieceOf('bytes=7897088-'), 'bytes=7897088-15897087');
  assert.equal(pieceOf('bytes=5-9'), 'bytes=5-9');
  assert.equal(pieceOf(undefined), undefined);
});

test('when the first lookup has no picture, adding a video looks again', async () => {
  const picture = audioFile();
  const { youtube } = setup({ answers: [both({ requested_formats: undefined, url: ADDRESS }), both()], picture: picture.bytes });
  assert.ok((await youtube.part(ID, 95, true)).picture.length);
});
