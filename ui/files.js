// Audio files: from the user into the library, and from the library into memory.
const RATE = 48000;
// ponytail: whole files are decoded into memory, about 23 MB a minute. Stream them if people need longer ones.
const LONGEST_MINUTES = 15;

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

// Adds one of the user's files to the library.
async function importFile(file, minutes = minutesIn(file)) {
  if (await minutes > LONGEST_MINUTES) throw new Error(`${file.name} is longer than ${LONGEST_MINUTES} minutes`);
  const bytes = await file.arrayBuffer();
  const stored = new Uint8Array(bytes.slice(0)); // decoding takes the original away
  let buffer;
  try {
    buffer = await decode(bytes);
  } catch {
    throw new Error(`${file.name} has no sound that InPerson8 can read`);
  }
  const [, name, type] = /^(.*?)(?:\.([^.]*))?$/.exec(file.name);
  const known = /^[a-z0-9]{1,5}$/i.test(type) ? type.toLowerCase() : 'audio';
  return { name: name.trim().slice(0, 80) || 'Sound', file: await app.run('store', stored, known), buffer };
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
