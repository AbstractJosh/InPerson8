// Gives a video player a file from the disk, piece by piece, so that it can jump and a long video never has to fit in memory.
const fs = require('node:fs');

// Which bytes a request for a range means, or null when the file has none there.
function partOf(range, size) {
  const [, first, last] = /^bytes=(\d+)-(\d*)$/.exec(range ?? 'bytes=0-') ?? [];
  const from = Number(first ?? NaN);
  const to = last ? Math.min(Number(last), size - 1) : size - 1;
  return from <= to ? { from, to } : null;
}

// Node's own Readable.toWeb can throw after the player has stopped reading, where nothing can catch it.
function streamOf(path, { from, to }) {
  const file = fs.createReadStream(path, { start: from, end: to, highWaterMark: 2 ** 18 });
  const reading = file.iterator();
  return new ReadableStream({
    async pull(controller) {
      const { done, value } = await reading.next();
      if (done) controller.close();
      else controller.enqueue(new Uint8Array(value));
    },
    cancel: () => new Promise((resolve) => { file.once('close', resolve).destroy(); }),
  }, { highWaterMark: 0 });
}

function serve(path, range) {
  const found = fs.statSync(path, { throwIfNoEntry: false });
  if (!found?.isFile()) return new Response(null, { status: 404 });
  const part = partOf(range, found.size);
  if (!part) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${found.size}` } });
  return new Response(streamOf(path, part), {
    status: range ? 206 : 200,
    headers: {
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*', // without it the window may show the video, but not read its pixels
      'Content-Length': String(part.to - part.from + 1),
      ...(range && { 'Content-Range': `bytes ${part.from}-${part.to}/${found.size}` }),
    },
  });
}

module.exports = { partOf, serve };
