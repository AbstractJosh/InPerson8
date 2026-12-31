// Audio and video files: from the user into the library, and the sound from the library into memory.
const RATE = 48000;
// ponytail: whole files are decoded into memory, about 23 MB a minute. Stream them if people need longer ones.
const LONGEST_MINUTES = 15;
const LARGEST = 500e6; // bytes of a video, as in src/library.js

const decode = (bytes) => new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes);

// Reads only the start of the file. Files that do not say how long they are count as short.
function minutesIn(file) {
  return new Promise((resolve) => {
    const audio = new Audio();
    const done = (seconds) => {
      URL.revokeObjectURL(audio.src);
      resolve(Number.isFinite(seconds) ? seconds / 60 : 0);
    };
    audio.onloadedmetadata = () => done(audio.duration);
    audio.onerror = () => done(0);
    audio.preload = 'metadata';
    audio.src = URL.createObjectURL(file);
  });
}

const checkLength = (name, minutes) => { if (minutes > LONGEST_MINUTES) throw new Error(`${name} is longer than ${LONGEST_MINUTES} minutes`); };

// What to call what is in a file, and the type of the file, or `other` when it has no usual one.
function namesIn(file, other) {
  const [, name, type] = /^(.*?)(?:\.([^.]*))?$/.exec(file.name);
  return { name: name.trim().slice(0, 80) || 'Sound', type: /^[a-z0-9]{1,5}$/i.test(type) ? type.toLowerCase() : other };
}

// Adds one of the user's files to the library, `ofVideo` when a video uses it.
async function importFile(file, minutes = minutesIn(file), ofVideo = false) {
  checkLength(file.name, await minutes);
  const bytes = await file.arrayBuffer();
  const stored = new Uint8Array(bytes.slice(0)); // decoding takes the original away
  let buffer;
  try {
    buffer = await decode(bytes);
  } catch {
    throw new Error(`${file.name} has no sound that InPerson8 can read`);
  }
  const { name, type } = namesIn(file, 'audio');
  return { name, file: await app.run('store', stored, type, ofVideo), buffer };
}

// A sound as a WAV of 16 bits, with silence after it when `length` samples are more than it has.
function wavOf(channels, rate, length = channels[0].length) {
  const count = channels.length;
  const bytes = new Uint8Array(44 + length * count * 2);
  const view = new DataView(bytes.buffer);
  const text = (at, letters) => bytes.set([...letters].map((letter) => letter.charCodeAt(0)), at);
  text(0, 'RIFF');
  view.setUint32(4, bytes.length - 8, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); // bytes until `data`
  view.setUint16(20, 1, true); // plain samples
  view.setUint16(22, count, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * count * 2, true);
  view.setUint16(32, count * 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, length * count * 2, true);
  channels.forEach((samples, channel) => {
    for (let i = 0; i < samples.length; i++) view.setInt16(44 + (i * count + channel) * 2, Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32768))), true);
  });
  return bytes;
}

// How long the picture of a video is, 0 when it does not say, or null when there is none to show.
function pictureIn(file) {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    const done = (seconds) => {
      const address = video.src;
      video.onerror = null;
      video.removeAttribute('src');
      video.load(); // closes the file
      URL.revokeObjectURL(address);
      resolve(seconds);
    };
    video.onloadeddata = () => done(video.videoWidth ? (Number.isFinite(video.duration) ? video.duration : 0) : null);
    video.onerror = () => done(null);
    video.muted = true;
    video.preload = 'auto';
    video.src = URL.createObjectURL(file);
  });
}

// Adds one of the user's videos to the library: its sound as a file of its own, so that it works like any other, and all of it for the
// picture. The sound is as long as the picture. A video without sound gets silence, and `silent` tells.
async function importVideo(file) {
  if (file.size > LARGEST) throw new Error(`${file.name} is larger than ${LARGEST / 1e6} MB`);
  checkLength(file.name, await minutesIn(file));
  const seconds = await pictureIn(file);
  if (seconds === null) throw new Error(`${file.name} has no picture that InPerson8 can play`);
  const sound = await file.arrayBuffer().then(decode).catch(() => null);
  const rate = sound?.sampleRate ?? 8000;
  const channels = sound ? Array.from({ length: sound.numberOfChannels }, (_, channel) => sound.getChannelData(channel)) : [new Float32Array(0)];
  const length = Math.max(channels[0].length, Math.round(seconds * rate));
  if (!length) throw new Error(`${file.name} does not say how long it is`);
  const { name, type } = namesIn(file, 'video');
  const picture = { file: await app.run('copy', app.pathOf(file), type), shift: 0 };
  const stored = await app.run('store', wavOf(channels, rate, length), 'wav', true);
  return { name, clip: wholeFile({ file: stored, buffer: { duration: length / rate } }, { picture }), silent: !sound };
}

// Every audio file that these clips use, by name.
async function loadFiles(clips) {
  const names = [...new Set(clips.map(({ file }) => file))];
  return new Map(await Promise.all(names.map(async (name) => {
    const bytes = await app.run('read', name);
    return [name, await decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))];
  })));
}

const wholeFile = ({ file, buffer }, more) => ({ id: crypto.randomUUID(), file, lane: 0, start: 0, in: 0, out: buffer.duration, gain: 1, pitch: 0, ...more });

if (typeof module !== 'undefined') module.exports = { wavOf };
