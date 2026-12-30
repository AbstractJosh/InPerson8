const el = (id) => document.getElementById(id);
const BARS = 40;
const GREETING = `Welcome ${NAMES[Math.floor(Math.random() * NAMES.length)]}`; // someone else every time
document.querySelector('#welcome h1').textContent = GREETING;

let state = null;
let view = 'board'; // or 'settings'
let devices = null;
let removed = null; // the last deleted sound and its place, for Undo
const panels = new Map(); // sound id -> { root, knob, clips, buffer, bars, broken }
const mixer = createMixer({ onChange: showPlaying });

// ---- Problems and Undo ----

let problemTimer;
function showProblem(message) {
  const place = el('details').open ? 'details-problem' : 'problem'; // not behind the dialog
  for (const id of ['problem', 'details-problem']) {
    el(id).textContent = id === place && message ? message : '';
    el(id).hidden = !el(id).textContent;
  }
  clearTimeout(problemTimer);
  if (message) problemTimer = setTimeout(showProblem, 8000);
}

const run = (...args) => app.run(...args).catch((error) => showProblem(error.message));

let toastTimer;
function showUndo(sound) {
  document.querySelector('#toast span').textContent = `Deleted ${sound.name}`;
  el('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el('toast').hidden = true; }, 8000);
}

el('undo').addEventListener('click', () => {
  el('toast').hidden = true;
  run('save-sound', removed.sound, removed.at);
});

// ---- Panels ----

function press(id) {
  const panel = panels.get(id);
  const sound = state.sounds.find((other) => other.id === id);
  if (panel?.buffer && sound) mixer.play(id, panel.buffer, sound.volume);
}

function createPanel(id) {
  const root = el('panel').content.firstElementChild.cloneNode(true);
  const find = (selector) => root.querySelector(selector);
  const knob = createKnob({
    label: '', value: 0.8, reset: 0.8,
    onInput: (volume) => mixer.setVolume(id, volume),
    onChange: (volume) => run('save-sound', { ...state.sounds.find((sound) => sound.id === id), volume }),
  });
  root.append(knob);
  find('.play').addEventListener('click', () => press(id));
  find('.stop').addEventListener('click', () => mixer.stop(id));
  find('.more').addEventListener('click', () => openDetails(id));
  root.addEventListener('contextmenu', () => openDetails(id));
  return { root, knob, find, clips: null, buffer: null, bars: null };
}

async function loadSound(panel, { id, clips }) {
  const key = JSON.stringify(clips);
  if (panel.clips === key) return;
  panel.clips = key;
  try {
    const buffer = clips.length ? await render(clips, await loadFiles(clips)) : null;
    if (panel.clips !== key) return; // edited again meanwhile
    mixer.stop(id);
    Object.assign(panel, { buffer, bars: buffer && barsOf(buffer), broken: !buffer });
  } catch {
    Object.assign(panel, { buffer: null, bars: null, broken: true });
  }
  panel.root.classList.toggle('broken', panel.broken);
  panel.root.title = panel.broken ? 'This sound is empty or its file is missing' : '';
  drawBars(panel, null);
}

// How loud each of the bars is, next to the loudest one.
function barsOf(buffer) {
  const channels = [0, 1].map((channel) => buffer.getChannelData(channel));
  const size = buffer.length / BARS;
  const step = Math.max(1, Math.floor(size / 2000));
  const bars = Array.from({ length: BARS }, (_, bar) => {
    let peak = 0;
    for (let i = Math.floor(bar * size); i < (bar + 1) * size && i < buffer.length; i += step) for (const samples of channels) peak = Math.max(peak, Math.abs(samples[i]));
    return peak;
  });
  const loudest = Math.max(...bars) || 1;
  return bars.map((peak) => peak / loudest);
}

function drawBars({ find, bars }, progress) {
  const canvas = find('canvas');
  const { clientWidth: width, clientHeight: height } = canvas;
  canvas.width = width * devicePixelRatio;
  canvas.height = height * devicePixelRatio;
  if (!bars) return;
  const context = canvas.getContext('2d');
  context.scale(devicePixelRatio, devicePixelRatio);
  const pitch = width / BARS;
  bars.forEach((level, bar) => {
    const tall = Math.max(2, level * height);
    context.fillStyle = progress === null ? '#5a5956' : bar / BARS < progress ? '#dfa94f' : '#3d3d41';
    context.beginPath();
    context.roundRect(bar * pitch + pitch * 0.2, (height - tall) / 2, pitch * 0.6, tall, pitch);
    context.fill();
  });
}

function showPlaying(id) {
  const panel = panels.get(id);
  if (!panel) return;
  const playing = mixer.progress(id) !== null;
  panel.root.classList.toggle('playing', playing);
  panel.find('.stop').hidden = !playing;
  const wasMoving = panel.moving;
  panel.moving = playing;
  if (!playing) drawBars(panel, null);
  else if (!wasMoving) requestAnimationFrame(function move() {
    const progress = mixer.progress(id);
    if (progress === null) return;
    drawBars(panel, progress);
    requestAnimationFrame(move);
  });
}

function showPanels() {
  for (const [id, panel] of panels) {
    if (state.sounds.some((sound) => sound.id === id)) continue;
    mixer.stop(id);
    panel.root.remove();
    panels.delete(id);
  }
  state.sounds.forEach((sound, at) => {
    if (!panels.has(sound.id)) panels.set(sound.id, createPanel(sound.id));
    const panel = panels.get(sound.id);
    if (el('panels').children[at] !== panel.root) el('panels').insertBefore(panel.root, el('panels').children[at] ?? null);
    const dead = state.deadKeys.includes(sound.keys);
    panel.find('.title').textContent = sound.name;
    panel.find('kbd').textContent = sound.keys && showKeys(sound.keys, state.printedKeys);
    panel.find('kbd').classList.toggle('dead', dead);
    panel.find('kbd').title = dead ? 'Another app uses this shortcut' : '';
    panel.find('.more').ariaLabel = `Options for ${sound.name}`;
    panel.find('.stop').ariaLabel = `Stop ${sound.name}`;
    panel.knob.set(sound.volume, `Volume of ${sound.name}`);
    loadSound(panel, sound);
  });
}

new ResizeObserver(() => { for (const [id, panel] of panels) drawBars(panel, mixer.progress(id)); }).observe(el('panels'));

// ---- Adding ----

async function addFiles(files) {
  const problems = [];
  document.body.classList.add('busy');
  for (const file of files) {
    try {
      const added = await importFile(file);
      await app.run('save-sound', { id: crypto.randomUUID(), name: added.name, keys: '', volume: 0.8, lanes: 1, clips: [wholeFile(added)] });
    } catch (error) {
      problems.push(error.message);
    }
  }
  document.body.classList.remove('busy');
  if (problems.length) showProblem(problems.join('. '));
}

for (const id of ['add', 'add-first']) el(id).addEventListener('click', () => el('files').click());
el('files').addEventListener('change', () => {
  addFiles([...el('files').files]);
  el('files').value = '';
});
document.addEventListener('dragover', (event) => {
  event.preventDefault();
  document.body.classList.add('dropping');
});
document.addEventListener('dragleave', (event) => { if (!event.relatedTarget) document.body.classList.remove('dropping'); });
document.addEventListener('drop', (event) => {
  event.preventDefault();
  document.body.classList.remove('dropping');
  addFiles([...event.dataTransfer.files]);
});

// ---- One sound's details ----

let opened = null; // the sound whose details are open
const openedSound = () => state.sounds.find(({ id }) => id === opened);

function openDetails(id) {
  showProblem();
  opened = id;
  el('sound-name').value = openedSound().name;
  showDetails();
  app.send('keyboard', true);
  el('details').showModal();
}

function showDetails() {
  const sound = openedSound();
  if (!sound) return el('details').close();
  const { keys } = sound;
  showKeysOn(el('sound-keys'), keys);
  el('clear-keys').hidden = !keys;
  const shown = keys && showKeys(keys, state.printedKeys);
  el('keys-note').textContent = state.deadKeys.includes(keys) ? `Another app uses ${shown}. Choose other keys.`
    : keys && !/Control|Alt|Super/.test(keys) ? `While InPerson8 is open, ${shown} won't work in other apps or games.` : '';
}

el('sound-name').addEventListener('change', () => {
  const name = el('sound-name').value.trim();
  if (name) run('save-sound', { ...openedSound(), name });
  else el('sound-name').value = openedSound().name;
});
el('clear-keys').addEventListener('click', () => run('save-sound', { ...openedSound(), keys: '' }));
el('edit').addEventListener('click', () => {
  app.send('edit', opened);
  el('details').close();
});
el('delete').addEventListener('click', () => {
  removed = { sound: openedSound(), at: state.sounds.indexOf(openedSound()) };
  run('remove-sound', opened);
  showUndo(removed.sound);
  el('details').close();
});
el('details').addEventListener('close', () => {
  opened = null;
  app.send('keyboard', view === 'settings');
});

// ---- Recording shortcuts ----

const HELD = [16, 17, 18, 91, 92]; // Shift, Ctrl, Alt and the Windows keys
let recording = null; // the button that waits for keys
let layout; // what this keyboard prints on its keys

function showKeysOn(button, keys) {
  button.textContent = button === recording ? 'Press the keys' : keys ? showKeys(keys, state.printedKeys) : 'None';
}

function recordOn(button, current, save) {
  const record = async (on) => {
    if ((recording === button) === on) return;
    recording = on ? button : null;
    showKeysOn(button, current());
    if (on) layout ??= await navigator.keyboard.getLayoutMap();
    await run('recording-keys', on);
  };
  button.addEventListener('click', () => record(true));
  button.addEventListener('blur', () => record(false));
  button.addEventListener('keydown', async (event) => {
    if (recording !== button) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') return record(false);
    const keys = shortcutFrom(event);
    if (!keys) {
      if (!HELD.includes(event.keyCode)) button.textContent = "Can't use that key";
      return;
    }
    await record(false);
    const printed = event.keyCode >= 186 && layout?.get(event.code)?.toLocaleUpperCase();
    if (printed) await run('set', { printedKeys: { ...state.printedKeys, [keys.split('+').at(-1)]: printed } });
    save(keys);
  });
}
recordOn(el('sound-keys'), () => openedSound()?.keys, (keys) => run('save-sound', { ...openedSound(), keys }));
recordOn(el('stop-keys'), () => state.stopKeys, (stopKeys) => run('set', { stopKeys }));

// ---- Devices ----

const OFF = { id: '', label: '' };

function fill(select, list, picked, ...first) {
  select.replaceChildren(...first.map((name) => new Option(name, '')), ...list.map(({ deviceId, label }) => new Option(plain(label), deviceId)));
  select.value = picked?.deviceId ?? '';
}

async function showDevices() {
  devices = pickDevices(await navigator.mediaDevices.enumerateDevices(), state);
  const { mics, cables, outputs, mic, cable, ears, listenOn } = devices;
  fill(el('mic'), mics, mic, 'None');
  fill(el('cable'), cables, cable, cables.length ? 'Off' : 'None found');
  fill(el('ears'), outputs, ears, 'Windows default');

  const [help, fix, page] = listenOn
    ? [`In Discord or your game, choose “${plain(listenOn.label)}” as the microphone and turn off noise suppression, or it may remove your sounds. Your voice goes through InPerson8, so keep it open.`]
    : cable ? [`Windows has the “${maker(cable.label) ?? plain(cable.label)}” input turned off. Open the sound settings, find it under input devices and allow it.`, 'Open sound settings', 'recording']
      : cables.length ? ['Choose a virtual mic so that other people hear your sounds.']
        : ['Windows needs a virtual mic before other people can hear your sounds. VB-CABLE is one, and it is free to download.', 'Get VB-CABLE', 'cable'];
  el('mic-help').textContent = help;
  el('mic-fix').hidden = !fix;
  el('mic-fix').textContent = fix ?? '';
  el('mic-fix').dataset.page = page ?? '';
  el('mic-state').textContent = listenOn ? 'Mic on' : 'Only you hear this';
  el('mic-state').classList.toggle('on', Boolean(listenOn));
  // The microphone stays closed until something can listen to the virtual one.
  await mixer.setDevices({ ears, mic, cable: listenOn && cable }).catch((error) => showProblem(`Windows did not open a sound device: ${error.message}`));
}

for (const name of ['mic', 'cable', 'ears']) {
  el(name).addEventListener('change', async () => {
    const device = (await navigator.mediaDevices.enumerateDevices()).find(({ deviceId }) => deviceId === el(name).value);
    await run('set', { [name]: device ? { id: device.deviceId, label: device.label } : name === 'ears' ? null : OFF });
  });
}
el('mic-fix').addEventListener('click', () => app.send('open', el('mic-fix').dataset.page));
navigator.mediaDevices.addEventListener('devicechange', showDevices);

// ---- The window ----

function show(next) {
  const before = state;
  state = next;
  document.body.dataset.view = view === 'settings' ? 'settings' : state.sounds.length ? 'board' : 'welcome';
  document.querySelector('header .name').textContent = document.body.dataset.view === 'board' ? GREETING : 'InPerson8';
  el('pin').ariaPressed = state.pinned;
  el('master').value = state.master;
  document.querySelector('.master output').textContent = `${Math.round(state.master * 100)}%`;
  mixer.setMaster(state.master);
  showPanels();
  showKeysOn(el('stop-keys'), state.stopKeys);
  if (el('details').open) showDetails();
  if (!before || ['mic', 'cable', 'ears'].some((name) => JSON.stringify(before[name]) !== JSON.stringify(state[name]))) showDevices();
}

function go(to) {
  view = to;
  showProblem();
  app.send('keyboard', view === 'settings');
  show(state);
}

el('to-settings').addEventListener('click', () => go('settings'));
el('mic-state').addEventListener('click', () => go('settings'));
el('back').addEventListener('click', () => go('board'));
el('pin').addEventListener('click', () => run('set', { pinned: !state.pinned }));
el('minimize').addEventListener('click', () => app.send('minimize'));
el('close').addEventListener('click', () => app.send('close'));
el('stop-all').addEventListener('click', () => mixer.stopAll());
el('master').addEventListener('input', () => {
  mixer.setMaster(el('master').valueAsNumber);
  document.querySelector('.master output').textContent = `${Math.round(el('master').valueAsNumber * 100)}%`;
});
el('master').addEventListener('change', () => run('set', { master: el('master').valueAsNumber }));

app.on('press', press);
app.on('stop', () => mixer.stopAll());
app.on('state', show);
app.run('state').then(show);
