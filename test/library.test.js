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
