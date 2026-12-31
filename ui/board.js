// The window and its board. `el`, `clock` and the timeline are in editor.js.
const BARS = 40;

let state = null;
const BOARDS = ['board', 'videos'];
let view = 'board'; // or 'videos', 'settings', 'editor' or 'youtube'
let tab = 'board'; // the one of BOARDS that Back goes to
let devices = null;
const panels = new Map(); // id of a sound or video -> { root, knob, clips, buffer, bars, still, cut, backdrop, isCut, broken }
const mixer = createMixer({ onChange: showPlaying });

// ---- The welcome ----

function greet() {
  document.querySelector('#welcome h1').textContent = `Welcome ${state.name || NAMES[Math.floor(Math.random() * NAMES.length)]}`;
}

// The logo flies to its place in the bar. The window can have any size, so both places are measured when it starts.
function enter() {
  if (!state || !document.body.classList.contains('welcoming')) return;
  document.body.classList.replace('welcoming', 'entering');
  const from = el('logo').getBoundingClientRect();
  const to = document.querySelector('header img').getBoundingClientRect();
  const x = to.x + to.width / 2 - from.x - from.width / 2;
  const y = to.y + to.height / 2 - from.y - from.height / 2;
  const timing = { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 900, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', fill: 'forwards' };
  const moves = [
    el('logo').animate({ transform: ['none', `translate(${x}px, ${y}px) scale(${to.height / from.height})`] }, timing),
    document.querySelector('#logo .waves').animate({ transform: ['rotate(0deg)', 'rotate(720deg)'] }, timing),
  ];
  const land = () => moves.forEach((move) => move.finish()); // what was measured is no longer true
  addEventListener('resize', land);
  moves[0].onfinish = () => {
    removeEventListener('resize', land);
    document.body.classList.remove('entering');
    el('welcome').remove();
  };
}

el('welcome').addEventListener('click', enter);
document.addEventListener('keydown', (event) => {
  if (['Enter', ' ', 'Escape'].includes(event.key) && !event.target.closest('button')) enter(); // a button clicks by itself
});

// ---- Problems and toasts ----

let problemTimer;
function showProblem(message) {
  el('problem').textContent = message ?? '';
  el('problem').hidden = !message;
  clearTimeout(problemTimer);
  if (message) problemTimer = setTimeout(showProblem, 8000);
}

const run = (...args) => app.run(...args).catch((error) => showProblem(error.message));

let toastTimer;
function showToast(text, action, work) {
  const button = document.querySelector('#toast button');
  document.querySelector('#toast span').textContent = text;
  button.textContent = action;
  button.onclick = () => {
    el('toast').hidden = true;
    work();
  };
  el('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el('toast').hidden = true; }, 8000);
}

// While the board floats on top it has no keyboard, so that a click on it does not take that away from a game.
let renaming = null; // the id of the sound whose name is being typed
const tellKeyboard = () => app.send('keyboard', !BOARDS.includes(view) || Boolean(renaming || recording || placed));

// ---- Panels ----

const soundOf = (id) => [...state.sounds, ...state.videos].find((sound) => sound.id === id);
const listOf = ({ place }) => (place ? state.videos : state.sounds);

function press(id) {
  const panel = panels.get(id);
  const sound = soundOf(id);
  if (!panel?.buffer || !sound) return;
  if (sound.place) playVideo(id);
  else mixer.play(id, panel.buffer, sound.volume);
}

function createPanel(id) {
  const root = el('panel').content.firstElementChild.cloneNode(true);
  const find = (selector) => root.querySelector(selector);
  const knob = createKnob({
    label: '', value: NEW_VOLUME, reset: NEW_VOLUME,
    onInput: (volume) => mixer.setVolume(id, volume),
    onChange: (volume) => run('save-sound', { ...soundOf(id), volume }),
  });
  find('kbd').before(knob);
  find('.play').addEventListener('click', () => press(id));
  find('.stop').addEventListener('click', () => mixer.stop(id));
  find('.edit').addEventListener('click', () => openEditor(id));
  find('.place').addEventListener('click', () => placeVideo(id));
  find('.loop').addEventListener('click', () => toggleLoop(id));
  find('.cut-out').addEventListener('click', () => toggleCutOut(id));
  find('.edit').hidden = Boolean(soundOf(id).place); // the timeline has no pictures yet
  for (const part of ['.place', '.loop']) find(part).hidden = !soundOf(id).place;
  find('.delete').addEventListener('click', () => {
    const sound = soundOf(id);
    const at = listOf(sound).indexOf(sound);
    run('remove-sound', id);
    showToast(`Deleted ${sound.name}`, 'Undo', () => run('save-sound', sound, at));
  });
  recordOn(find('.keys'), find('kbd'), () => soundOf(id)?.keys, (keys) => setKeys(id, keys));

  const title = find('.title');
  const rename = () => {
    if (renaming === id) return;
    renaming = id;
    title.readOnly = false;
    tellKeyboard();
    title.focus();
    title.select();
  };
  title.addEventListener('click', rename);
  title.addEventListener('keydown', (event) => {
    if (title.readOnly) {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      return rename();
    }
    if (event.key === 'Escape') title.value = soundOf(id).name;
    if (!['Enter', 'Escape'].includes(event.key)) return;
    event.preventDefault();
    title.blur();
  });
  title.addEventListener('blur', () => {
    if (renaming !== id) return;
    renaming = null;
    title.readOnly = true;
    getSelection().removeAllRanges(); // else it stays highlighted, and the next click on it would not select it all
    title.scrollTop = 0;
    tellKeyboard();
    const name = title.value.replace(/\s+/g, ' ').trim();
    const sound = soundOf(id);
    title.value = name || sound?.name;
    if (name && sound && name !== sound.name) run('save-sound', { ...sound, name });
  });
  return { root, knob, find, clips: null, buffer: null, bars: null };
}

async function setKeys(id, keys) {
  const { keys: before } = soundOf(id);
  await run('save-sound', { ...soundOf(id), keys });
  if (keys && soundOf(id)?.keys === keys && !/Control|Alt|Super/.test(keys)) {
    showToast(`${showKeys(keys, state.printedKeys)} now works only in InPerson8, not in other apps or games`, 'Undo', () => run('save-sound', { ...soundOf(id), keys: before }));
  }
}

async function loadSound(panel, { id, clips }) {
  const key = JSON.stringify(clips);
  if (panel.clips === key) return;
  panel.clips = key;
  try {
    const buffer = clips.length ? await render(clips, await loadFiles(clips)) : null;
    const still = clips[0]?.picture ? await stillOf(clips[0]) : null;
    if (panel.clips !== key) return; // edited again meanwhile
    mixer.stop(id);
    const { cut, backdrop } = (still && withoutGreen(still)) ?? {};
    Object.assign(panel, { buffer, still, cut, backdrop, bars: buffer && barsOf(buffer), broken: !buffer });
  } catch {
    Object.assign(panel, { buffer: null, still: null, cut: null, bars: null, broken: true });
  }
  panel.find('.cut-out').hidden = !panel.cut;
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

function drawBars(panel, progress) {
  const { find, bars } = panel;
  const still = pictureOn(panel);
  const canvas = find('canvas');
  const { clientWidth: width, clientHeight: height } = canvas;
  canvas.width = width * devicePixelRatio;
  canvas.height = height * devicePixelRatio;
  if (!bars) return;
  const context = canvas.getContext('2d');
  context.scale(devicePixelRatio, devicePixelRatio);
  if (still) return drawStill(context, still, width, height, progress);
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
  if (!playing) hideVideo(id);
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
    if (soundOf(id)) continue;
    if (placed?.id === id) placeVideo(id); // which closes it
    mixer.stop(id);
    panel.root.remove();
    panels.delete(id);
  }
  for (const [list, parent] of [[state.sounds, el('panels')], [state.videos, el('clips')]]) list.forEach((sound, at) => {
    if (!panels.has(sound.id)) panels.set(sound.id, createPanel(sound.id));
    const panel = panels.get(sound.id);
    if (parent.children[at] !== panel.root) parent.insertBefore(panel.root, parent.children[at] ?? null);
    const dead = state.deadKeys.includes(sound.keys);
    if (renaming !== sound.id) panel.find('.title').value = sound.name;
    showKeysOn(panel.find('.keys'), panel.find('kbd'), sound.keys);
    panel.find('kbd').classList.toggle('dead', dead);
    panel.find('.keys').title = dead ? 'Another app uses this shortcut. Set a different one' : 'Set a shortcut. Press again for none';
    for (const [part, label] of [['.play', 'Play'], ['.stop', 'Stop'], ['.keys', 'Set a shortcut for'], ['.place', 'Place'], ['.loop', 'Loop'], ['.cut-out', 'Remove the green background of'], ['.edit', 'Edit'], ['.delete', 'Delete']]) panel.find(part).ariaLabel = `${label} ${sound.name}`;
    panel.find('.loop').ariaPressed = Boolean(sound.loop);
    const isCut = Boolean(sound.cutOut);
    panel.find('.cut-out').ariaPressed = isCut;
    if (panel.isCut !== isCut) drawBars(Object.assign(panel, { isCut }), mixer.progress(sound.id));
    panel.knob.set(sound.volume, `Volume of ${sound.name}`);
    loadSound(panel, sound);
  });
}

const resizing = new ResizeObserver(() => { for (const [id, panel] of panels) drawBars(panel, mixer.progress(id)); });
for (const id of ['panels', 'clips']) resizing.observe(el(id));

// ---- Adding, in the last panel ----

// Either the plus, the question where the sound comes from, or a recording that is being made.
function showAdd(part) {
  for (const id of ['plus', 'choices', 'take']) el(id).hidden = id !== part;
}

el('plus').addEventListener('click', () => {
  showAdd('choices');
  el('from-file').focus();
});
el('from-file').addEventListener('click', () => {
  showAdd('plus');
  el('files').click();
});
el('from-youtube').addEventListener('click', () => {
  showAdd('plus');
  openYoutube();
});
document.addEventListener('pointerdown', (event) => { if (!el('choices').hidden && !el('choices').contains(event.target)) showAdd('plus'); });
document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !el('choices').hidden) showAdd('plus'); });

// `add` can bring something to tell the user. `last` is the panel after the newest one.
async function addEach(files, last, add) {
  enter();
  const problems = [];
  document.body.classList.add('busy');
  for (const file of files) {
    try {
      const problem = await add(file);
      if (problem) problems.push(problem);
    } catch (error) {
      problems.push(error.message);
    }
  }
  document.body.classList.remove('busy');
  last.scrollIntoView({ block: 'nearest' }); // and with it the newest one
  if (problems.length) showProblem(problems.join('. '));
}
const addFiles = (files) => addEach(files, el('add'), async (file) => {
  const added = await importFile(file);
  await app.run('save-sound', { id: crypto.randomUUID(), name: added.name, keys: '', volume: NEW_VOLUME, lanes: 1, clips: [wholeFile(added)] });
});

el('files').addEventListener('change', () => {
  const files = [...el('files').files];
  el('files').value = '';
  if (editing) addClips(files);
  else addFiles(files);
});
document.addEventListener('dragover', (event) => {
  event.preventDefault();
  document.body.classList.add('dropping');
});
document.addEventListener('dragleave', (event) => { if (!event.relatedTarget) document.body.classList.remove('dropping'); });
document.addEventListener('drop', (event) => {
  event.preventDefault();
  document.body.classList.remove('dropping');
  const files = [...event.dataTransfer.files];
  if (!editing) return view === 'videos' ? addVideos(files) : addFiles(files);
  const { time, lane } = pointAt(event);
  addClips(files, snapped(time, snapPoints()), lane);
});

// ---- Recording ----

let take = null; // what records the microphone; empty while Windows still opens it

const timeLine = (seconds) => `${clock(seconds, 0)} / ${clock(LONGEST_TAKE, 0)}`;

function showTake() {
  showAdd(take ? 'take' : 'plus');
  document.querySelector('#take [role="status"]').textContent = take?.done ? 'Recording' : 'Opening your mic';
  document.querySelector('#take [role="timer"]').textContent = timeLine(0);
  el('take').classList.toggle('on', Boolean(take?.done));
  el('take-stop').disabled = !take?.done;
  tellBusy();
}

// An update waits for this.
const tellBusy = () => app.send('busy', Boolean(take || editing || fetching || el('on-camera').checked || (devices?.listenOn && devices.mic)));

async function startTake() {
  if (take) return;
  showAdd('plus');
  if (!devices?.mic) return showProblem(devices?.mics.length ? 'Choose your microphone in the settings first' : 'Windows has no microphone to record');
  showProblem();
  let wanted = true;
  take = { stop: () => { wanted = false; } };
  showTake();
  try {
    take = await openTake(devices.mic.deviceId);
  } catch (error) {
    take = null;
    showTake();
    return showProblem(`Windows did not open your microphone: ${error.message}`);
  }
  if (!wanted) take.stop(false); // cancelled while Windows opened the microphone
  showTake();
  requestAnimationFrame(function move() {
    if (!take) return;
    document.querySelector('#take [role="timer"]').textContent = timeLine(take.seconds());
    el('level').value = take.level();
    requestAnimationFrame(move);
  });
  const recorded = await take.done;
  take = null;
  showTake();
  if (!recorded) return;
  let number = 1;
  while (state.sounds.some(({ name }) => name === `Recording ${number}`)) number++;
  await addFiles([new File([recorded], `Recording ${number}.webm`)]);
}

el('from-recording').addEventListener('click', startTake);
el('take-stop').addEventListener('click', () => take?.stop());
el('take-cancel').addEventListener('click', () => take?.stop(false));

// ---- Recording shortcuts ----

const HELD = [16, 17, 18, 91, 92]; // Shift, Ctrl, Alt and the Windows keys
let recording = null; // the button that waits for keys
let layout; // what this keyboard prints on its keys

// `shown` shows the keys. It can be the button itself.
function showKeysOn(button, shown, keys) {
  button.ariaPressed = button === recording;
  shown.textContent = button === recording ? 'Press the keys' : keys ? showKeys(keys, state.printedKeys) : shown === button ? 'None' : '';
}

function recordOn(button, shown, current, save) {
  const record = async (on) => {
    if ((recording === button) === on) return;
    recording = on ? button : null;
    tellKeyboard();
    showKeysOn(button, shown, current());
    if (on) layout ??= await navigator.keyboard.getLayoutMap();
    await run('recording-keys', on);
  };
  button.addEventListener('click', async () => {
    if (recording !== button) return record(true);
    await record(false);
    if (current()) save('');
  });
  button.addEventListener('blur', () => record(false));
  button.addEventListener('keydown', async (event) => {
    if (recording !== button) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') return record(false);
    const keys = shortcutFrom(event);
    if (!keys) {
      if (!HELD.includes(event.keyCode)) shown.textContent = "Can't use that key";
      return;
    }
    await record(false);
    const printed = event.keyCode >= 186 && layout?.get(event.code)?.toLocaleUpperCase();
    if (printed) await run('set', { printedKeys: { ...state.printedKeys, [keys.split('+').at(-1)]: printed } });
    save(keys);
  });
}
recordOn(el('stop-keys'), el('stop-keys'), () => state.stopKeys, (stopKeys) => run('set', { stopKeys }));

// ---- Devices ----

const OFF = { id: '', label: '' };

function fill(select, list, picked, ...first) {
  select.replaceChildren(...first.map((name) => new Option(name, '')), ...list.map(({ deviceId, label }) => new Option(plain(label), deviceId)));
  select.value = picked?.deviceId ?? '';
}

// The Steam mic passes on raw data. Unless Windows has both its ends in the same format, voices come out slowed down.
// ponytail: Chromium does not tell the bit depth, which has to match too. The help asks for all three.
async function distorts({ cable, listenOn }) {
  if (!listenOn || !/steam streaming/i.test(cable.label)) return false;
  const { sampleRate: { min, max }, channelCount } = listenOn.getCapabilities(); // the device's own rate and 48000
  const context = new AudioContext({ sinkId: cable.deviceId });
  const same = context.sampleRate === (min < 48000 ? min : max) && context.destination.maxChannelCount === channelCount.max;
  await context.close();
  return !same;
}

let looks = 0;

async function showDevices() {
  const look = ++looks;
  const picked = pickDevices(await navigator.mediaDevices.enumerateDevices(), state);
  const distorted = await distorts(picked);
  if (look !== looks) return; // a later look knows better
  devices = picked;
  const { mics, cables, outputs, cameras, mic, cable, ears, listenOn, obs } = devices;
  fill(el('mic'), mics, mic, 'None');
  fill(el('cable'), cables, cable, cables.length ? 'Off' : 'None found');
  fill(el('ears'), outputs, ears, 'Windows default');
  fill(el('camera'), cameras, devices.camera, 'None');
  el('camera-help').textContent = obs
    ? 'In Discord, choose “OBS Virtual Camera” as the camera. Then turn on the camera at the bottom of the video board, and keep InPerson8 open.'
    : 'Other people see your videos through the virtual camera of OBS, which is free to download. OBS itself can stay closed.';
  el('camera-fix').hidden = Boolean(obs);

  const [help, fix, page] = distorted
    ? ['Windows has the two ends of the Steam mic in different formats, so people would hear you slowed down. Open the sound settings and give “Steam Streaming Microphone” the same format under output and under input, such as 2 channels, 32 bit, 48000 Hz.', 'Open sound settings', 'recording']
    : listenOn
    ? [`In Discord or your game, choose “${plain(listenOn.label)}” as the microphone and turn off noise suppression, or it may remove your sounds. Your voice goes through InPerson8, so keep it open.`]
    : cable ? [`Windows has the “${maker(cable.label) ?? plain(cable.label)}” input turned off. Open the sound settings, find it under input devices and allow it.`, 'Open sound settings', 'recording']
      : cables.length ? ['Choose a virtual mic so that other people hear your sounds.']
        : ['Windows needs a virtual mic before other people can hear your sounds. VB-CABLE is one, and it is free to download.', 'Get VB-CABLE', 'cable'];
  el('mic-help').textContent = help;
  el('mic-fix').hidden = !fix;
  el('mic-fix').textContent = fix ?? '';
  el('mic-fix').dataset.page = page ?? '';
  el('mic-state').textContent = distorted ? 'Fix your mic' : listenOn ? 'Mic on' : 'Only you hear this';
  el('mic-state').classList.toggle('on', Boolean(listenOn));
  el('mic-state').classList.toggle('bad', distorted);
  tellBusy();
  // The microphone stays closed until something can listen to the virtual one.
  for (const output of [speakers, preview]) output.setSinkId(ears?.deviceId ?? '').catch(() => {}); // else the timeline and YouTube stay on the last ones
  await mixer.setDevices({ ears, mic, cable: listenOn && cable }).catch((error) => showProblem(`Windows did not open a sound device: ${error.message}`));
}

for (const name of ['mic', 'cable', 'ears', 'camera']) {
  el(name).addEventListener('change', async () => {
    const chosen = el(name).value; // the lists may be filled again meanwhile
    const device = (await navigator.mediaDevices.enumerateDevices()).find(({ deviceId }) => deviceId === chosen);
    await run('set', { [name]: device ? { id: device.deviceId, label: device.label } : name === 'ears' ? null : OFF });
    if (name === 'camera' && el('on-camera').checked) startCamera(chosen);
  });
}
el('mic-fix').addEventListener('click', () => app.send('open', el('mic-fix').dataset.page));
el('camera-fix').addEventListener('click', () => app.send('open', 'obs'));
navigator.mediaDevices.addEventListener('devicechange', showDevices);

// ---- Updates ----

let updateLater = false; // "Not now" lasts until the next start

function updateLine({ version, percent, waiting, problem }) {
  if (waiting) return `InPerson8 ${version} installs when you close the app`;
  if (percent !== null) return `Downloading InPerson8 ${version}, ${percent}%`;
  return problem ?? `InPerson8 ${version} is out`;
}

function showUpdate() {
  const { update, askUpdates } = state;
  const agreed = Boolean(update) && update.percent !== null;
  const shown = agreed || Boolean(update && askUpdates && !updateLater);
  el('update').hidden = !shown;
  document.querySelector('#update p').textContent = shown ? updateLine(update) : '';
  for (const id of ['update-now', 'update-later', 'update-never']) el(id).hidden = agreed;
  el('update-now').textContent = update?.problem ? 'Try again' : 'Update';
  el('ask-updates').checked = askUpdates;
}

el('update-now').addEventListener('click', () => run('update'));
el('update-later').addEventListener('click', () => {
  updateLater = true;
  showUpdate();
});
el('update-never').addEventListener('click', () => run('set', { askUpdates: false }));
el('ask-updates').addEventListener('change', () => {
  updateLater = false;
  run('set', { askUpdates: el('ask-updates').checked });
});

// ---- The window ----

function show(next) {
  const before = state;
  state = next;
  if (!before) greet();
  document.body.dataset.view = view;
  for (const name of BOARDS) el(`tab-${name}`).ariaPressed = name === view;
  el('pin').ariaPressed = state.pinned;
  masterKnob.set(state.master);
  setMaster(state.master);
  showPanels();
  showUpdate();
  showKeysOn(el('stop-keys'), el('stop-keys'), state.stopKeys);
  if (document.activeElement !== el('name')) el('name').value = state.name;
  if (editing && document.activeElement !== el('title')) el('title').value = edited().name;
  if (!before || ['mic', 'cable', 'ears', 'camera'].some((name) => JSON.stringify(before[name]) !== JSON.stringify(state[name]))) showDevices();
}

function go(to) {
  view = to;
  if (BOARDS.includes(to)) tab = to;
  if (placed) placeVideo(placed.id); // which closes it
  if (take) take.stop(); // it could not be seen any more
  hush();
  showProblem();
  tellKeyboard();
  tellBusy();
  show(state);
  showDevices(); // Windows does not tell when a device gets another format
}

el('name').addEventListener('change', () => run('set', { name: el('name').value.trim() }));
el('name').addEventListener('keydown', (event) => { if (event.key === 'Enter') el('name').blur(); });
el('to-settings').addEventListener('click', () => go('settings'));
el('mic-state').addEventListener('click', () => go('settings'));
el('back').addEventListener('click', () => (editing ? leaveEditor() : go(tab)));
for (const name of BOARDS) el(`tab-${name}`).addEventListener('click', () => go(name));
el('pin').addEventListener('click', () => run('set', { pinned: !state.pinned }));
el('minimize').addEventListener('click', () => app.send('minimize'));
el('close').addEventListener('click', () => app.send('close'));
el('stop-all').addEventListener('click', stopEverything);
function setMaster(master) {
  mixer.setMaster(master);
  preview.volume = loudness(master) * loudness(NEW_VOLUME); // as loud as the sound will be on the board
}
const masterKnob = createKnob({ label: 'Master volume', value: 0.8, reset: 0.8, onInput: setMaster, onChange: (master) => run('set', { master }) });
document.querySelector('.master').append(masterKnob);

app.on('press', press);
app.on('stop', stopEverything);
app.on('state', show);
// On its own: a whole new state every second would move the knob that the user is turning.
app.on('update', (update) => {
  if (!state) return; // it comes with the first state
  state.update = update;
  showUpdate();
});
app.run('state').then(show);
