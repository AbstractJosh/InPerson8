// The user's sounds, videos and settings: library.json, and the files they use in sounds/.
// A video is a sound with a place in the picture of the camera. Its clips have a file with the picture next to the one with the sound.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { isShortcut, showKeys } = require('../ui/shortcut');

const MAX_LANES = 8;
const FILE = /^[0-9a-f-]{36}\.[a-z0-9]{1,5}$/;
const DEFAULTS = { name: '', master: 0.8, pinned: true, askUpdates: true, bounds: null, mic: null, cable: null, ears: null, camera: null, stopKeys: '', printedKeys: {}, keepFiles: false, sounds: [], videos: [] };

const number = (low, high) => (value) => Number.isFinite(value) && value >= low && value <= high;
const isText = (longest) => (value) => typeof value === 'string' && value.length <= longest;
const yesNo = (value) => typeof value === 'boolean';
const isKeys = (value) => value === '' || isShortcut(value);
const isDevice = (value) => value === null || (isText(300)(value?.id) && isText(300)(value?.label));
const SETTINGS = {
  name: isText(40), // for the welcome; empty for a random one
  master: number(0, 1),
  pinned: yesNo, askUpdates: yesNo,
  bounds: (value) => ['x', 'y', 'width', 'height'].every((side) => Number.isInteger(value?.[side])),
  mic: isDevice, cable: isDevice, ears: isDevice, camera: isDevice,
  stopKeys: isKeys,
  printedKeys: (value) => typeof value === 'object' && value !== null && Object.entries(value).every(([key, name]) => isShortcut(key) && isText(3)(name)),
};

// `shift` is how much later a moment has its picture than its sound, each in its own file.
const isCrop = (crop) => [crop?.x, crop?.y].every(number(0, 1)) && [crop.width, crop.height].every(number(0.01, 1)) && crop.x + crop.width < 1.001 && crop.y + crop.height < 1.001;
const isPicture = (picture) => FILE.test(picture?.file) && number(-1e5, 1e5)(picture.shift) && (picture.crop === undefined || isCrop(picture.crop));
const isPlace = (place) => number(0, 1)(place?.x) && number(0, 1)(place.y) && number(0.1, 1)(place.size);
const isClip = (lanes) => (clip) => isText(36)(clip?.id) && FILE.test(clip.file) && Number.isInteger(clip.lane) && number(0, lanes - 1)(clip.lane)
  && number(0, 1e5)(clip.start) && number(0, 1e5)(clip.in) && number(0, 1e5)(clip.out) && clip.out > clip.in && number(0, 4)(clip.gain)
  && number(-12, 12)(clip.pitch ?? 0) // clips from older versions have none
  && (clip.picture === undefined || isPicture(clip.picture));
const isSound = (sound) => /^[0-9a-f-]{36}$/.test(sound?.id) && isText(80)(sound.name) && sound.name.trim() !== '' && isKeys(sound.keys) && number(0, 1)(sound.volume)
  && Number.isInteger(sound.lanes) && number(1, MAX_LANES)(sound.lanes) && Array.isArray(sound.clips) && sound.clips.every(isClip(sound.lanes))
  && (sound.place === undefined || isPlace(sound.place)) && ['loop', 'cutOut', 'muted'].every((name) => sound[name] === undefined || yesNo(sound[name]));

// `most` is the largest file to copy, in bytes.
function createLibrary({ dir, most = 500e6 }) {
  const file = path.join(dir, 'library.json');
  const sounds = path.join(dir, 'sounds');
  const videos = path.join(dir, 'videos'); // apart, because versions without videos delete every file in `sounds` that no sound uses
  for (const place of [sounds, videos]) fs.mkdirSync(place, { recursive: true });
  const find = (name) => [videos, sounds].map((place) => path.join(place, name)).find((found, at) => at === 1 || fs.existsSync(found));

  let library = { ...DEFAULTS };
  const all = () => [...library.sounds, ...library.videos];
  if (fs.existsSync(file)) {
    try {
      library = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
    } catch {
      fs.copyFileSync(file, `${file}.damaged`);
      library.keepFiles = true; // the damaged library may still need them
      save();
    }
  }
  if (!library.keepFiles) {
    const used = new Set(all().flatMap(({ clips }) => clips.flatMap((clip) => [clip.file, clip.picture?.file])));
    for (const place of [sounds, videos]) for (const name of fs.readdirSync(place)) if (!used.has(name)) fs.rmSync(path.join(place, name));
  }

  function save() {
    fs.writeFileSync(`${file}.new`, JSON.stringify(library, null, 2));
    fs.renameSync(`${file}.new`, file); // a crash mid-write must not lose the sounds
  }

  function checkFree(keys, except) {
    if (!keys) return;
    const other = all().find((sound) => sound.keys === keys && sound.id !== except);
    const user = other ? other.name : library.stopKeys === keys && except !== 'stop' && 'Stop all';
    if (user) throw new Error(`${showKeys(keys, library.printedKeys)} is already used by ${user}`);
  }

  return {
    get: () => structuredClone(library),

    set(patch) {
      for (const [name, value] of Object.entries(patch)) if (!Object.hasOwn(SETTINGS, name) || !SETTINGS[name](value)) throw new Error('That setting is not valid');
      checkFree(patch.stopKeys, 'stop');
      library = { ...library, ...patch };
      save();
    },

    // With `at` it also moves to that place in its list. A new one goes to the end without it.
    saveSound(sound, at) {
      if (!isSound(sound)) throw new Error('That sound is not valid');
      checkFree(sound.keys, sound.id);
      const { id, name, keys, volume, lanes, clips, place, loop, cutOut, muted } = sound;
      const clean = { id, name: name.trim(), keys, volume, lanes, clips, ...(place && { place }), ...(loop && { loop }), ...(cutOut && { cutOut }), ...(muted && { muted }) };
      const list = place ? 'videos' : 'sounds';
      const before = library[list].findIndex((other) => other.id === id);
      library[list] = library[list].filter((other) => other.id !== id).toSpliced(at ?? (before < 0 ? Infinity : before), 0, clean);
      save();
    },

    // Its files stay until the next start, so that this can be undone.
    removeSound(id) {
      for (const list of ['sounds', 'videos']) library[list] = library[list].filter((sound) => sound.id !== id);
      save();
    },

    store(bytes, type, ofVideo = false) {
      const name = `${crypto.randomUUID()}.${type}`;
      if (!FILE.test(name) || !(bytes instanceof Uint8Array)) throw new Error('That file cannot be added');
      fs.writeFileSync(path.join(ofVideo ? videos : sounds, name), bytes);
      return name;
    },

    // Videos are too large to come from the window as bytes.
    async copy(from, type) {
      const name = `${crypto.randomUUID()}.${type}`;
      const file = await fs.promises.stat(from);
      if (!FILE.test(name) || !file.isFile()) throw new Error('That file cannot be added');
      if (file.size > most) throw new Error(`${path.basename(from)} is too large`);
      await fs.promises.copyFile(from, path.join(videos, name));
      return name;
    },

    pathOf(name) {
      if (!FILE.test(name)) throw new Error('No such file');
      return find(name);
    },

    read(name) {
      if (!FILE.test(name)) throw new Error('No such sound file');
      return fs.readFileSync(find(name));
    },
  };
}

module.exports = { createLibrary };
