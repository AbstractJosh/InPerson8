// The video board. A video is a sound with a place in the picture, so its panel, its shortcut and its sound are those of any sound.
// The rest of the window, with `panels`, `mixer` and `soundOf`, is in board.js.
const LATE = 0.1; // seconds that the picture may be away from the sound. Up to there it plays a little faster or slower to get back
const PATIENCE = 500; // milliseconds that the sound waits for the picture

const camera = createCamera({
  canvas: el('picture'),
  onFrame: (bytes) => app.send('camera-frame', bytes),
  onLost: () => showProblem('Your webcam is gone'),
});

// ---- The camera: what other people see ----

const problemOf = ({ name, message }) => (name === 'NotReadableError' ? 'Another app is using your webcam. Choose OBS Virtual Camera in that app, then try again'
  : name === 'Error' ? message : `Windows did not open your webcam: ${message}`);

function stopCamera() {
  camera.stop(); // and with it the webcam
  run('camera-off');
}

// Also for another webcam while it is on.
async function startCamera(deviceId = devices?.camera?.deviceId) {
  showProblem();
  try {
    if (!devices?.obs) throw new Error('InPerson8 needs the virtual camera of OBS. Get it in the settings');
    if (deviceId === undefined && state.camera?.id) throw new Error(`${plain(state.camera.label)} is not connected. Connect it, or choose another camera in the settings`);
    await camera.start(deviceId, () => app.run('camera-on'));
  } catch (error) {
    el('on-camera').checked = false;
    stopCamera();
    showProblem(problemOf(error));
  }
  tellBusy();
}

el('on-camera').addEventListener('change', () => {
  if (el('on-camera').checked) return startCamera();
  stopCamera();
  tellBusy();
});

// The sound goes through the mixer, so this has none.
function createFilm() {
  const film = document.createElement('video');
  film.muted = true;
  film.preload = 'auto';
  film.crossOrigin = 'anonymous'; // else the pixels cannot be read
  return film;
}
const film = createFilm();
const addressOf = ({ file }) => `library://files/${file}`;

// ---- Playing ----

let shown = null; // the id of the video in the picture
let presses = 0; // so that a video that takes long to open cannot come after a newer one

// Waits until a film shows the moment `time`, and tells whether it does. `seeked` is no help: it can come before there is a picture.
// `enough` is how much has to be there: 2 for that moment, 3 to play on from it.
async function cue(film, address, time, enough, patience) {
  if (film.src !== address || film.error) film.src = address;
  film.currentTime = time;
  const until = performance.now() + patience;
  const isThere = () => film.readyState >= enough && !film.seeking;
  while (!isThere() && !film.error && performance.now() < until) await new Promise((resolve) => { setTimeout(resolve, 5); });
  return isThere();
}

// ponytail: plays the first clip only, which is all that a video has until the timeline can cut one.
async function playVideo(id) {
  const press = ++presses;
  const again = shown === id;
  if (shown) mixer.stop(shown);
  if (again && soundOf(id).loop) return; // the way to stop it with its shortcut
  const { clips: [{ picture, in: from }] } = soundOf(id);
  const start = from + picture.shift;
  film.pause();
  await cue(film, addressOf(picture), start, 3, PATIENCE);
  const [video, { buffer } = {}] = [soundOf(id), panels.get(id)];
  if (press !== presses || !video || !buffer) return;
  shown = id;
  mixer.play(id, buffer, video.volume, video.loop);
  film.loop = Boolean(video.loop);
  film.play().catch(() => {}); // the sound plays anyway
  camera.show(film, () => {
    let behind = start + mixer.progress(id) * buffer.duration - film.currentTime;
    if (film.loop) behind -= Math.round(behind / buffer.duration) * buffer.duration; // one of the two has begun again already
    if (!film.seeking && !film.ended) {
      if (Math.abs(behind) > LATE) film.currentTime += behind;
      else film.playbackRate = 1 + behind * 2;
    }
    const { place, cutOut: isCut } = soundOf(id);
    return { place: placed?.id === id ? placed.place : place, backdrop: isCut && panels.get(id).backdrop };
  });
}

// The mixer tells when a sound has stopped, for whatever reason.
function hideVideo(id) {
  if (shown !== id) return;
  shown = null;
  film.pause();
  camera.clear();
}

function toggleLoop(id) {
  const loop = !soundOf(id).loop;
  mixer.setLoop(id, loop);
  if (shown === id) film.loop = loop;
  run('save-sound', { ...soundOf(id), loop });
}

function stopEverything() {
  presses++;
  mixer.stopAll();
}

// ---- Adding ----

const addVideos = (files) => addEach(files, el('add-video'), async (file) => {
  const { name, clip, silent } = await importVideo(file);
  const isGreen = Boolean(withoutGreen(await stillOf(clip))?.sure);
  const id = crypto.randomUUID();
  await app.run('save-sound', { id, name, keys: '', volume: NEW_VOLUME, lanes: 1, clips: [clip], place: CENTER, cutOut: isGreen });
  if (isGreen) showToast(`Removed the green background of ${name}`, 'Undo', () => toggleCutOut(id));
  return silent && `${file.name} has no sound that InPerson8 can read, so it plays without`;
});

el('add-video').addEventListener('click', () => el('video-files').click());
el('video-files').addEventListener('change', () => {
  const files = [...el('video-files').files];
  el('video-files').value = '';
  addVideos(files);
});

// ---- Stills ----

// One moment of a video, for its panel. Not the very first, which is often black.
async function stillOf({ picture, in: from, out }) {
  const opened = createFilm();
  try {
    if (!await cue(opened, addressOf(picture), from + picture.shift + Math.min(1, (out - from) / 10), 2, 10000)) throw new Error('There is no picture');
    return await createImageBitmap(opened);
  } finally {
    opened.removeAttribute('src');
    opened.load(); // closes the file
  }
}

// The still without its green background, or null when it has none.
function withoutGreen(still) {
  const scale = Math.min(1, 640 / still.width); // enough for a panel, and quick
  const cut = new OffscreenCanvas(Math.ceil(still.width * scale), Math.ceil(still.height * scale));
  const context = cut.getContext('2d');
  context.drawImage(still, 0, 0, cut.width, cut.height);
  const picture = context.getImageData(0, 0, cut.width, cut.height);
  const backdrop = backdropOf(picture);
  if (!backdrop) return null;
  cutOut(picture.data, backdrop.color);
  context.putImageData(picture, 0, 0);
  return { cut, backdrop: backdrop.color, sure: backdrop.sure };
}

// What a panel shows of its video.
const pictureOn = ({ still, cut, isCut }) => (isCut && cut) || still;

async function toggleCutOut(id) {
  await run('save-sound', { ...soundOf(id), cutOut: !soundOf(id).cutOut });
  showPlacing();
}

// Fills the space that a sound has for its bars, with a line for how far the video is.
function drawStill(context, still, width, height, progress) {
  const scale = Math.max(width / still.width, height / still.height);
  const [wide, high] = [still.width * scale, still.height * scale];
  context.beginPath();
  context.roundRect(0, 0, width, height, 6);
  context.clip();
  context.drawImage(still, (width - wide) / 2, (height - high) / 2, wide, high);
  if (progress === null) return;
  context.fillStyle = '#dfa94f';
  context.fillRect(0, height - 3, width * progress, 3);
}

// ---- The place of a video: drag its still over the picture. Other people never see that, because it is not in the picture ----

let placed = null; // { id, place } while the user puts a video somewhere

function showPlacing() {
  const still = pictureOn((placed && panels.get(placed.id)) ?? {});
  el('placing').hidden = !still;
  for (const [id, { root, find }] of panels) if (root.parentElement === el('clips')) find('.place').ariaPressed = id === placed?.id;
  if (!still) return;
  const { x, y, width, height } = boxOf(placed.place, still);
  Object.assign(el('placing').style, {
    left: `${x / FRAME.width * 100}%`, top: `${y / FRAME.height * 100}%`, width: `${width / FRAME.width * 100}%`, height: `${height / FRAME.height * 100}%`,
  });
  const canvas = el('placing').querySelector('canvas');
  if (canvas.still === still) return;
  Object.assign(canvas, { width: still.width, height: still.height, still });
  canvas.getContext('2d').drawImage(still, 0, 0);
}

function placeVideo(id) {
  placed = placed?.id === id || !panels.get(id)?.still ? null : { id, place: soundOf(id).place };
  tellKeyboard();
  showPlacing();
  if (placed) el('placing').focus();
}

function savePlace(place = placed.place) {
  placed.place = place;
  showPlacing();
  run('save-sound', { ...soundOf(placed.id), place });
}

let hold = null; // where the pointer took it
el('placing').addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  el('placing').setPointerCapture(event.pointerId);
  const box = el('placing').getBoundingClientRect();
  const middle = [box.x + box.width / 2, box.y + box.height / 2];
  hold = { x: event.clientX, y: event.clientY, place: placed.place, middle, corner: Boolean(event.target.closest('.corner')) };
});
el('placing').addEventListener('pointermove', (event) => {
  if (!hold || !placed) return;
  const { x, y, place, middle, corner } = hold;
  const { width, height } = el('picture').getBoundingClientRect();
  const away = (toX, toY) => Math.hypot(toX - middle[0], toY - middle[1]);
  placed.place = corner ? resized(place, away(event.clientX, event.clientY) / away(x, y)) : moved(place, (event.clientX - x) / width, (event.clientY - y) / height);
  showPlacing();
});
el('placing').addEventListener('lostpointercapture', () => {
  const changed = placed && hold && hold.place !== placed.place;
  hold = null;
  if (changed) savePlace();
});
el('placing').addEventListener('dblclick', () => savePlace(CENTER));
el('placing').addEventListener('keydown', (event) => {
  const step = event.shiftKey ? 0.05 : 0.01;
  const [right, down] = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key] ?? [];
  if (event.key === 'Escape') placeVideo(placed.id);
  else if (right !== undefined) savePlace(moved(placed.place, right, down));
  else if (['+', '=', '-'].includes(event.key)) savePlace(resized(placed.place, event.key === '-' ? 1 / 1.1 : 1.1));
  else return;
  event.preventDefault();
});
