// Finds videos on YouTube and gets a part of their sound, and of their picture. yt-dlp finds them; the bytes are downloaded here, which is much faster.
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

// Not in the installer: YouTube changes often, and yt-dlp has to be able to replace itself.
const TOOLS = [
  { file: 'yt-dlp.exe', size: 23676803, sha256: '4ecf269cf8d492df9a1e5c8b52658a2b531bb18cb7739045229707fa3d8c76b6', url: 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/yt-dlp.exe' },
  { file: 'qjs.exe', size: 1979896, sha256: 'b1315b129faab4fd7fa466946289f33446917476e86cbb5ad523124318e6628c', url: 'https://github.com/quickjs-ng/quickjs/releases/download/v0.19.0/qjs-windows-x86_64.exe' },
];
const AROUND = 30; // seconds before and after the pin
const MOST = 12; // search results
const LAST_ATTEMPT = 2; // to get an address that works, counted from 0. ui/youtube.js counts the same way
const OFFLINE = 'YouTube cannot be reached. Check your internet connection';
const PIECE = 8e6; // bytes. YouTube sends more than ten million at once forty times slower
const HEAD = 2 ** 18; // enough bytes for the table of a video of many hours
const ID = /^[A-Za-z0-9_-]{11}$/;
const SOUND = 'ba[ext=m4a][protocol=https][audio_channels<=?2]/ba[ext=m4a][protocol=https]';
const PICTURE = 'bv[vcodec^=avc1][ext=mp4][protocol=https]'; // apart from the sound. YouTube has no quick way to get both in one file
const HEIGHT = 720; // the picture is chosen to be this or less, also when it is a tall one

// Where to download something, or null when that is not at YouTube.
const trackOf = ({ url, http_headers: headers } = {}) => (URL.canParse(url) && /^https:\/\/[^/]+\.googlevideo\.com$/.test(new URL(url).origin) ? { url, headers } : null);

const isId = (id) => typeof id === 'string' && ID.test(id); // it only ever goes into a link

// The video that a link goes to, or null when the text is not a link to YouTube.
function videoIn(text) {
  let link;
  try {
    link = new URL(/^https?:/i.test(text.trim()) ? text.trim() : `https://${text.trim()}`);
  } catch {
    return null;
  }
  const host = link.hostname.replace(/^(www|m|music)\./, '');
  if (!['youtube.com', 'youtu.be'].includes(host)) return null;
  const id = host === 'youtu.be' ? link.pathname.slice(1) : link.searchParams.get('v') ?? /^\/(?:shorts|live|embed)\/([^/]+)/.exec(link.pathname)?.[1];
  if (!isId(id)) throw new Error('That link does not go to a video');
  return id;
}

function around(pin, seconds) {
  if (seconds <= AROUND * 2) return { from: 0, to: Infinity };
  if (!Number.isFinite(pin) || pin < 0 || pin > seconds) throw new Error('Drop the pin somewhere in the video');
  return { from: Math.max(0, pin - AROUND), to: Math.min(seconds, pin + AROUND) };
}

// An M4A or MP4 file from YouTube starts with a description of what is in it. After it comes a table (sidx) of how long every block is, and
// how many bytes. This finds the blocks between two moments, and when the first of them starts and the last one ends.
function bytesFor(head, from, to, what = 'sound') {
  let at = 0;
  while (at + 8 <= head.length && head.toString('latin1', at + 4, at + 8) !== 'sidx') at += Math.max(8, head.readUInt32BE(at));
  if (at + 40 > head.length) throw new Error(`YouTube has no ${what} for this video that InPerson8 can read`);
  const wide = head[at + 8] === 1;
  const units = head.readUInt32BE(at + 16); // in a second
  const gap = wide ? Number(head.readBigUInt64BE(at + 28)) : head.readUInt32BE(at + 24);
  const rows = at + (wide ? 40 : 32);
  const count = head.readUInt16BE(rows - 2);
  let byte = at + head.readUInt32BE(at) + gap;
  let time = 0;
  let part = null;
  for (let row = rows; row < rows + count * 12; row += 12) {
    const size = head.readUInt32BE(row) & 0x7fffffff;
    const length = head.readUInt32BE(row + 4) / units;
    if (time + length > from && time < to) part = { init: at, first: part?.first ?? byte, last: byte + size - 1, start: part?.start ?? time, end: time + length };
    byte += size;
    time += length;
  }
  if (!part) throw new Error(`There is no ${what} at that place`);
  return part;
}

// What to tell the user when yt-dlp fails. `final` when another try cannot help.
function explain(error) {
  if (error.code === 'ENOENT') return Object.assign(new Error('yt-dlp is missing. Go back and open YouTube again to download it'), { final: true });
  const said = error.stderr ?? '';
  if (/getaddrinfo|Failed to resolve|timed out|Connection (refused|aborted|reset)/i.test(said)) return Object.assign(new Error(OFFLINE), { final: true });
  const reason = /ERROR: (?:\[[^\]]*\] )?(?:[\w-]{11}: )?(.+)/.exec(said)?.[1].split(/\. |; please/)[0].trim();
  return new Error(`YouTube did not give this: ${reason || 'no reason given'}`);
}

function createYoutube({ dir, tools = TOOLS, run, fetch = globalThis.fetch }) {
  const at = (file) => path.join(dir, file);
  const stopping = new AbortController();
  const videos = new Map(); // id -> what yt-dlp found out about it
  let getting = null;
  let updating = null;

  run ??= (file, args) => new Promise((resolve, reject) => {
    execFile(at(file), args, { windowsHide: true, maxBuffer: 2 ** 26, timeout: 90000, signal: stopping.signal }, (error, stdout, stderr) => (
      error ? reject(Object.assign(error, { stderr })) : resolve(stdout)
    ));
  });

  const ytDlp = (...args) => run('yt-dlp.exe', ['--ignore-config', '--no-plugin-dirs', '--encoding', 'utf-8', '--socket-timeout', '15', '--cache-dir', at('cache'), ...args]);
  const ask = async (...args) => {
    try {
      return JSON.parse(await ytDlp('-J', ...args));
    } catch (error) {
      throw explain(error);
    }
  };
  // An old yt-dlp is the usual reason why something fails.
  const update = () => { updating ??= ytDlp('-U').catch(() => {}); return updating; };

  async function twice(first, second = first) {
    try {
      return await first();
    } catch (error) {
      if (error.final) throw error;
      await update();
      return second();
    }
  }

  async function lookUp(id, ...how) {
    const found = await ask('--no-playlist', '-S', `res:${HEIGHT}`, '-f', `${PICTURE}+(${SOUND})/${SOUND}`, ...how, '--', `https://www.youtube.com/watch?v=${id}`);
    const { title, channel, duration, requested_formats: formats } = found; // no list when there is only the sound
    const sound = trackOf(formats ? formats.find(({ vcodec }) => vcodec === 'none') : found);
    if (!(duration > 0) || !sound) throw new Error('YouTube has no sound for this video that InPerson8 can read');
    const video = { id, title: String(title), channel: String(channel ?? ''), seconds: duration, sound, picture: trackOf(formats?.find(({ acodec }) => acodec === 'none')) };
    videos.set(id, video);
    return video;
  }
  // As a player that needs no JavaScript, or as the players that yt-dlp prefers, which takes three times as long.
  const quickly = (id) => lookUp(id, '--no-js-runtimes', '--extractor-args', 'youtube:player_client=visionos');
  const thoroughly = (id) => lookUp(id, '--no-js-runtimes', '--js-runtimes', `quickjs:${at('qjs.exe')}`);

  // Addresses expire, and YouTube refuses about one in six quick ones for no visible reason. So the second attempt is a new quick one.
  async function find(id, attempt = 0) {
    if (!isId(id)) throw new Error('No such video');
    if (attempt === 0 && videos.has(id)) return videos.get(id);
    if (attempt < LAST_ATTEMPT) return twice(() => quickly(id), () => thoroughly(id));
    await update();
    return thoroughly(id);
  }

  async function download({ url, headers }, first, last) {
    const response = await fetch(url, { headers: { ...headers, Range: `bytes=${first}-${last}` }, signal: AbortSignal.any([stopping.signal, AbortSignal.timeout(60000)]) })
      .catch(() => { throw new Error(OFFLINE); });
    if (response.status !== 206) throw Object.assign(new Error('YouTube refused the download. Try again later'), { refused: true });
    return Buffer.from(await response.arrayBuffer());
  }

  async function cutOut(track, from, to, what) {
    const head = await download(track, 0, HEAD - 1);
    const { init, first, last, start, end } = bytesFor(head, from, to, what);
    const pieces = [head.subarray(0, init)];
    for (let at = first; at <= last; at += PIECE) pieces.push(await download(track, at, Math.min(last, at + PIECE - 1)));
    return { bytes: Buffer.concat(pieces), start, end };
  }

  async function partOf({ seconds, sound, picture }, pin, withPicture) {
    const { from, to } = around(pin, seconds);
    if (withPicture && !picture) throw Object.assign(new Error('YouTube has no picture for this video that InPerson8 can show'), { refused: true }); // another lookup can bring one
    // Blocks are about ten seconds long, so there is a little more than asked for. `in` and `out` say what to use.
    const { bytes, start, end } = await cutOut(sound, from, to, 'sound');
    const part = { bytes, in: from - start, out: to - start, pin: pin === null ? 0 : pin - from };
    if (!withPicture) return part;
    // It covers all of that sound, for when the user makes the clip longer. Its times are those of the whole video, `shift` more than in the sound.
    return { ...part, picture: (await cutOut(picture, start, end, 'picture')).bytes, shift: start };
  }

  const brief = ({ id, title, channel, duration, seconds = duration }) => ({ id, title: String(title), channel: String(channel ?? ''), seconds });

  return {
    ready: () => tools.every(({ file }) => fs.existsSync(at(file))),

    getTools(onPercent) {
      getting ??= (async () => {
        fs.mkdirSync(dir, { recursive: true });
        const missing = tools.filter(({ file }) => !fs.existsSync(at(file)));
        const total = missing.reduce((sum, { size }) => sum + size, 0);
        let done = 0;
        for (const { file, url, sha256 } of missing) {
          const response = await fetch(url, { signal: stopping.signal }).catch(() => null);
          if (!response?.ok) throw new Error('The download failed. Check your internet connection and try again');
          const parts = [];
          for await (const part of response.body) {
            parts.push(part);
            done += part.length;
            onPercent(Math.min(100, Math.floor((done / total) * 100)));
          }
          const bytes = Buffer.concat(parts);
          if (crypto.createHash('sha256').update(bytes).digest('hex') !== sha256) throw new Error('The download is damaged. Try again');
          fs.writeFileSync(at(`${file}.new`), bytes);
          fs.renameSync(at(`${file}.new`), at(file));
        }
      })().finally(() => { getting = null; });
      return getting;
    },

    async search(text) {
      if (typeof text !== 'string' || !text.trim() || text.length > 300) throw new Error('Type what to look for');
      const id = videoIn(text);
      if (id) return [brief(await find(id))];
      const { entries } = await twice(() => ask('--flat-playlist', '--', `ytsearch${MOST}:${text.trim()}`));
      return entries.filter(({ id: found, duration }) => isId(found) && duration > 0).map(brief); // live streams have no length
    },

    // The addresses of the sound and, if there is one, of the picture. `attempt` counts the ones that did not play.
    async listen(id, attempt) {
      const { sound, picture } = await find(id, attempt);
      return { sound: sound.url, picture: picture?.url ?? null };
    },

    async part(id, pin, withPicture = false) {
      for (let attempt = 0; ; attempt++) {
        try {
          return await partOf(await find(id, attempt), pin, withPicture);
        } catch (error) {
          if (!error.refused || attempt === LAST_ATTEMPT) throw error;
        }
      }
    },

    stop: () => stopping.abort(),
  };
}

// The player of the window asks for all that is left of a file, for which YouTube is as slow. When it gets a piece, it asks for the next.
const pieceOf = (range) => range?.replace(/^bytes=(\d+)-$/, (_, first) => `bytes=${first}-${Number(first) + PIECE - 1}`);

module.exports = { around, bytesFor, createYoutube, pieceOf, videoIn };
