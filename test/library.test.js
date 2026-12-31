const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createLibrary } = require('../src/library');

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'inperson8-'));
const bytes = new Uint8Array([1, 2, 3]);
const soundOf = (file, more = {}) => ({ id: '00000000-0000-4000-8000-000000000001', name: 'Horn', keys: '', volume: 0.8, lanes: 1, clips: [{ id: 'c', file, lane: 0, start: 0, in: 0, out: 1, gain: 1 }], ...more });

test('sounds and their files are there after a restart', () => {
  const dir = folder();
  const library = createLibrary({ dir });
  const file = library.store(bytes, 'mp3');
  library.saveSound(soundOf(file));
  library.set({ master: 0.5 });
  const again = createLibrary({ dir });
  assert.deepEqual(again.get().sounds, [soundOf(file)]);
  assert.equal(again.get().master, 0.5);
  assert.deepEqual([...again.read(file)], [1, 2, 3]);
});

test('saving a sound again changes it in place', () => {
  const library = createLibrary({ dir: folder() });
  const file = library.store(bytes, 'mp3');
  library.saveSound(soundOf(file));
  library.saveSound(soundOf(file, { id: '00000000-0000-4000-8000-000000000002', name: 'Bell' }));
  library.saveSound(soundOf(file, { name: 'Airhorn' }));
  assert.deepEqual(library.get().sounds.map(({ name }) => name), ['Airhorn', 'Bell']);
});

test('a removed sound can come back where it was, until the next start clears its file', () => {
  const dir = folder();
  const library = createLibrary({ dir });
  const [one, two] = [library.store(bytes, 'mp3'), library.store(bytes, 'wav')];
  library.saveSound(soundOf(one));
  library.saveSound(soundOf(two, { id: '00000000-0000-4000-8000-000000000002' }));
  library.removeSound(soundOf(one).id);
  assert.equal(library.get().sounds.length, 1);
  library.saveSound(soundOf(one), 0);
  assert.equal(library.get().sounds[0].clips[0].file, one);
  library.removeSound(soundOf(one).id);
  createLibrary({ dir });
  assert.deepEqual(fs.readdirSync(path.join(dir, 'sounds')), [two]);
});

test('a damaged library is kept aside and no sound file is deleted', () => {
  const dir = folder();
  const file = createLibrary({ dir }).store(bytes, 'mp3');
  fs.writeFileSync(path.join(dir, 'library.json'), '{"sounds": [');
  const library = createLibrary({ dir });
  assert.deepEqual(library.get().sounds, []);
  assert.ok(fs.existsSync(path.join(dir, 'sounds', file)));
  assert.ok(fs.existsSync(path.join(dir, 'library.json.damaged')));
  library.set({ master: 0.4 });
  createLibrary({ dir }); // the start after that must not clear them either
  assert.ok(fs.existsSync(path.join(dir, 'sounds', file)));
});

test('only sound files of the library can be read', () => {
  const library = createLibrary({ dir: folder() });
  for (const bad of ['../library.json', 'C:\\Windows\\win.ini', 'nothing.mp3', '', null]) assert.throws(() => library.read(bad), String(bad));
});

test('odd file types and sounds that make no sense are refused', () => {
  const library = createLibrary({ dir: folder() });
  const file = library.store(bytes, 'mp3');
  assert.throws(() => library.store(bytes, '../exe'));
  assert.throws(() => library.store('text', 'mp3'));
  const [clip] = soundOf(file).clips;
  for (const more of [{ id: 'x' }, { name: '' }, { name: 'n'.repeat(81) }, { keys: 'Escape' }, { volume: 2 }, { lanes: 0 }, { lanes: 9 }, { clips: null },
    { clips: [{ ...clip, file: '../a.mp3' }] }, { clips: [{ ...clip, out: 0 }] }, { clips: [{ ...clip, lane: 1 }] }, { clips: [{ ...clip, start: NaN }] }, { clips: [{ ...clip, gain: -1 }] },
    { clips: [{ ...clip, pitch: 13 }] }, { clips: [{ ...clip, pitch: '1' }] }]) {
    assert.throws(() => library.saveSound(soundOf(file, more)), JSON.stringify(more));
  }
  assert.deepEqual(library.get().sounds, []);
});

test('a clip keeps its pitch, up to an octave either way', () => {
  const library = createLibrary({ dir: folder() });
  const sound = soundOf(library.store(bytes, 'mp3'));
  for (const pitch of [-12, 0, 12]) {
    library.saveSound({ ...sound, clips: [{ ...sound.clips[0], pitch }] });
    assert.equal(library.get().sounds[0].clips[0].pitch, pitch);
  }
});

test('one shortcut plays one sound', () => {
  const library = createLibrary({ dir: folder() });
  const file = library.store(bytes, 'mp3');
  library.saveSound(soundOf(file, { keys: 'F6' }));
  assert.throws(() => library.saveSound(soundOf(file, { id: '00000000-0000-4000-8000-000000000002', keys: 'F6' })), /Horn/);
  library.saveSound(soundOf(file, { keys: 'F6', name: 'Same one' }));
  assert.throws(() => library.set({ stopKeys: 'F6' }), /Same one/);
  library.set({ stopKeys: 'F7' });
  assert.throws(() => library.saveSound(soundOf(file, { keys: 'F7' })), /Stop/);
});

test('settings that make no sense are refused', () => {
  const library = createLibrary({ dir: folder() });
  for (const bad of [{ master: 3 }, { pinned: 'yes' }, { sounds: [] }, { mic: 'x' }, { stopKeys: 'Escape' }, { constructor: 1 }]) assert.throws(() => library.set(bad), JSON.stringify(bad));
});

test('it looks for updates until the user turns that off', () => {
  const dir = folder();
  const library = createLibrary({ dir });
  assert.equal(library.get().askUpdates, true);
  library.set({ askUpdates: false });
  assert.equal(createLibrary({ dir }).get().askUpdates, false);
});

const CENTER = { x: 0.5, y: 0.5, size: 0.5 };
const videoOf = (file, picture, more = {}) => {
  const sound = soundOf(file, { id: '00000000-0000-4000-8000-00000000000a', name: 'Clip', place: CENTER, ...more });
  return { ...sound, clips: sound.clips.map((clip) => ({ ...clip, picture: { file: picture, shift: 0 } })) };
};

test('a video is kept apart from the sounds', () => {
  const dir = folder();
  const library = createLibrary({ dir });
  const video = videoOf(library.store(bytes, 'wav', true), library.store(bytes, 'mp4', true));
  library.saveSound(video);
  const again = createLibrary({ dir }).get();
  assert.deepEqual(again.videos, [video]);
  assert.deepEqual(again.sounds, []);
});

test('both files of a video survive a restart, until it is removed', () => {
  const dir = folder();
  const library = createLibrary({ dir });
  const [sound, picture] = [library.store(bytes, 'wav', true), library.store(bytes, 'mp4', true)];
  library.saveSound(videoOf(sound, picture));
  const again = createLibrary({ dir });
  assert.deepEqual([...again.read(sound)], [1, 2, 3]);
  assert.deepEqual([...fs.readFileSync(again.pathOf(picture))], [1, 2, 3]);
  again.removeSound(videoOf(sound, picture).id);
  assert.deepEqual(again.get().videos, []);
  createLibrary({ dir });
  assert.deepEqual(fs.readdirSync(path.join(dir, 'videos')), []);
});

// They delete every file next to the sounds that no sound uses, and do not know videos.
test('versions without videos leave the files of videos alone', async () => {
  const dir = folder();
  const library = createLibrary({ dir });
  const from = path.join(folder(), 'film.mp4');
  fs.writeFileSync(from, bytes);
  const files = [library.store(bytes, 'wav', true), await library.copy(from, 'mp4')];
  assert.deepEqual(fs.readdirSync(path.join(dir, 'sounds')), []);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'videos')).sort(), files.sort());
});

test('a video changes in place, and comes back in its own list', () => {
  const library = createLibrary({ dir: folder() });
  const [sound, picture] = [library.store(bytes, 'wav', true), library.store(bytes, 'mp4', true)];
  const [one, two] = [videoOf(sound, picture), videoOf(sound, picture, { id: '00000000-0000-4000-8000-00000000000b' })];
  library.saveSound(one);
  library.saveSound(two);
  library.saveSound({ ...one, place: { x: 0, y: 1, size: 0.1 } });
  assert.deepEqual(library.get().videos.map(({ place }) => place.size), [0.1, 0.5]);
  library.removeSound(one.id);
  library.saveSound(one, 0);
  assert.deepEqual(library.get().videos, [one, two]);
});

test('one shortcut plays one sound or one video', () => {
  const library = createLibrary({ dir: folder() });
  const [sound, picture] = [library.store(bytes, 'wav', true), library.store(bytes, 'mp4', true)];
  library.saveSound(soundOf(sound, { keys: 'F6' }));
  assert.throws(() => library.saveSound(videoOf(sound, picture, { keys: 'F6' })), { message: 'F6 is already used by Horn' });
  library.saveSound(videoOf(sound, picture, { keys: 'F7' }));
  assert.throws(() => library.saveSound(soundOf(sound, { keys: 'F7' })), { message: 'F7 is already used by Clip' });
  assert.throws(() => library.set({ stopKeys: 'F7' }), { message: 'F7 is already used by Clip' });
});

test('videos that make no sense are refused', () => {
  const library = createLibrary({ dir: folder() });
  const [sound, picture] = [library.store(bytes, 'wav', true), library.store(bytes, 'mp4', true)];
  const video = videoOf(sound, picture);
  for (const place of [null, {}, { x: 1.1, y: 0.5, size: 0.5 }, { x: 0.5, y: 0.5, size: 0.05 }, { x: 0.5, size: 0.5 }, { x: 0.5, y: NaN, size: 0.5 }]) {
    assert.throws(() => library.saveSound({ ...video, place }), JSON.stringify(place));
  }
  for (const wrong of [null, { file: '../a.mp4', shift: 0 }, { file: picture, shift: NaN }, { file: picture }]) {
    assert.throws(() => library.saveSound({ ...video, clips: [{ ...video.clips[0], picture: wrong }] }), JSON.stringify(wrong));
  }
  assert.deepEqual(library.get().videos, []);
});

test('large files are copied, without passing through the window', async () => {
  const dir = folder();
  const library = createLibrary({ dir });
  const from = path.join(folder(), 'A video.MP4');
  fs.writeFileSync(from, bytes);
  const name = await library.copy(from, 'mp4');
  assert.match(name, /\.mp4$/);
  assert.deepEqual([...fs.readFileSync(library.pathOf(name))], [1, 2, 3]);
  await assert.rejects(library.copy(path.dirname(from), 'mp4'));
  await assert.rejects(library.copy(from, 'sixsix'));
  await assert.rejects(library.copy(from, '../a'));
  await assert.rejects(createLibrary({ dir, most: 2 }).copy(from, 'mp4'), { message: 'A video.MP4 is too large' });
  assert.throws(() => library.pathOf('../library.json'));
});

test('the user can choose a webcam, or none', () => {
  const library = createLibrary({ dir: folder() });
  assert.equal(library.get().camera, null);
  library.set({ camera: { id: 'c', label: 'USB Camera' } });
  assert.equal(library.get().camera.label, 'USB Camera');
  assert.throws(() => library.set({ camera: 'USB Camera' }));
});

test('a video remembers whether it loops, and whether its green background is gone', () => {
  const library = createLibrary({ dir: folder() });
  const video = videoOf(library.store(bytes, 'wav', true), library.store(bytes, 'mp4', true));
  for (const name of ['loop', 'cutOut']) {
    library.saveSound({ ...video, [name]: true });
    assert.equal(library.get().videos[0][name], true);
    library.saveSound({ ...video, [name]: false });
    assert.deepEqual(library.get().videos, [video]); // nothing is kept about it
    assert.throws(() => library.saveSound({ ...video, [name]: 'yes' }));
  }
});

test('a picture can be cropped, but not to something outside it', () => {
  const library = createLibrary({ dir: folder() });
  const files = [library.store(bytes, 'wav', true), library.store(bytes, 'mp4', true)];
  const cropped = (crop) => { const video = videoOf(...files); return { ...video, clips: video.clips.map((clip) => ({ ...clip, picture: { ...clip.picture, crop } })) }; };
  const crop = { x: 0.1, y: 0.2, width: 0.9, height: 0.5 };
  library.saveSound(cropped(crop));
  assert.deepEqual(library.get().videos[0].clips[0].picture.crop, crop);
  library.saveSound(cropped(undefined));
  for (const wrong of [null, {}, { ...crop, x: 0.2 }, { ...crop, height: 0 }, { ...crop, y: -0.1 }, { ...crop, width: '1' }]) assert.throws(() => library.saveSound(cropped(wrong)), /not valid/, JSON.stringify(wrong));
});

test('a video can be muted, and stays that way', () => {
  const dir = folder();
  const library = createLibrary({ dir });
  const video = videoOf(library.store(bytes, 'wav', true), library.store(bytes, 'mp4', true));
  library.saveSound({ ...video, muted: true });
  assert.equal(createLibrary({ dir }).get().videos[0].muted, true);
  library.saveSound({ ...video, muted: false });
  assert.deepEqual(library.get().videos, [video]);
  assert.throws(() => library.saveSound({ ...video, muted: 'yes' }), /not valid/);
});

test('a sound moves to another place in the list, and stays there when it is saved again', () => {
  const dir = folder();
  const library = createLibrary({ dir });
  const file = library.store(bytes, 'wav');
  const [a, b, c] = ['a', 'b', 'c'].map((name) => soundOf(file, { id: `00000000-0000-4000-8000-00000000000${name}`, name }));
  for (const sound of [a, b, c]) library.saveSound(sound);
  const order = () => createLibrary({ dir }).get().sounds.map(({ name }) => name).join('');
  library.saveSound(a, 2);
  assert.equal(order(), 'bca');
  library.saveSound(a, 1);
  assert.equal(order(), 'bac');
  library.saveSound({ ...a, volume: 1 });
  assert.equal(order(), 'bac');
  library.saveSound(c, 0);
  assert.equal(order(), 'cba');
});
