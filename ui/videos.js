// The video board. A video is a sound with a place in the picture, so its panel, its shortcut and its sound are those of any sound.
// The rest of the window, with `panels`, `mixer` and `soundOf`, is in board.js.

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

// ---- Playing ----

const reel = createReel();
let shown = null; // the id of the video in the picture
let presses = 0; // so that a video that takes long to open cannot come after a newer one

async function playVideo(id) {
  const press = ++presses;
  const again = shown === id;
  if (shown) mixer.stop(shown);
  if (again && soundOf(id).loop) return; // the way to stop it with its shortcut
  await reel.open(soundOf(id).clips);
  const [video, { buffer } = {}] = [soundOf(id), panels.get(id)];
  if (press !== presses || !video || !buffer) return;
  shown = id;
  mixer.play(id, buffer, video.muted ? 0 : video.volume, video.loop);
  camera.show(() => {
    const { place, cutOut: isCut, loop } = soundOf(id);
    const { film, file, crop } = reel.at(mixer.progress(id) * buffer.duration, { loop }) ?? {};
    return { element: film, crop, place: placed?.id === id ? placed.place : place, backdrop: isCut && panels.get(id).backdrops.get(file) };
  });
}

// The mixer tells when a sound has stopped, for whatever reason.
function hideVideo(id) {
  if (shown !== id) return;
  shown = null;
  reel.rest();
  camera.clear();
}

function toggleLoop(id) {
  const loop = !soundOf(id).loop;
  mixer.setLoop(id, loop);
  run('save-sound', { ...soundOf(id), loop });
}

// Its picture goes on.
function toggleMute(id) {
  const { muted, volume } = soundOf(id);
  mixer.setVolume(id, muted ? volume : 0);
  run('save-sound', { ...soundOf(id), muted: !muted });
}

function stopEverything() {
  presses++;
  mixer.stopAll();
}

// ---- Adding ----

// What makes a video of a sound: in the center, and without its background when that is a green screen.
const newPlace = async (clip) => ({ place: CENTER, cutOut: Boolean(withoutGreen(await stillOf(shotsOf([clip])[0]))?.sure) });

const addVideos = (files) => addEach(files, el('add-video'), async (file) => {
  const { name, clip, silent } = await importVideo(file);
  const video = { id: crypto.randomUUID(), name, keys: '', volume: NEW_VOLUME, lanes: 1, clips: [clip], ...await newPlace(clip) };
  await app.run('save-sound', video);
  if (video.cutOut) showToast(`Removed the green background of ${name}`, 'Undo', () => toggleCutOut(video.id));
  return silent && `${file.name} has no sound that InPerson8 can read, so it plays without`;
});

// Either the plus, or the question where the video comes from.
function showSources(on) {
  el('plus-video').hidden = on;
  el('video-choices').hidden = !on;
}
el('plus-video').addEventListener('click', () => {
  showSources(true);
  el('video-from-file').focus();
});
el('video-from-file').addEventListener('click', () => {
  showSources(false);
  el('video-files').click();
});
el('video-from-youtube').addEventListener('click', () => {
  showSources(false);
  openYoutube();
});
document.addEventListener('pointerdown', (event) => { if (!el('video-choices').contains(event.target)) showSources(false); });
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') showSources(false); });
el('video-files').addEventListener('change', () => {
  const files = [...el('video-files').files];
  el('video-files').value = '';
  addVideos(files);
});

// ---- Stills ----

// One moment of a shot, for a panel. Not the very first, which is often black.
async function stillOf({ file, at, from, to }) {
  const opened = createFilm();
  try {
    if (!await cue(opened, addressOf(file), at + Math.min(1, (to - from) / 10), 2, 10000)) throw new Error('There is no picture');
    for (let tries = 0; ; tries++) {
      try {
        return await createImageBitmap(opened);
      } catch (error) {
        if (tries === 100) throw error; // Chromium can say that a picture is there a moment before it is
        await new Promise((resolve) => { setTimeout(resolve, 20); });
      }
    }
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

// What a panel needs of its pictures: a still of the first shot, and the green of every file that has a background like that.
async function lookAt(clips) {
  const shots = shotsOf(clips);
  const firsts = shots.filter((shot) => shots.find(({ file }) => file === shot.file) === shot);
  const stills = await Promise.all(firsts.map(stillOf));
  const greens = stills.map(withoutGreen);
  const found = greens.some((one) => one?.sure) ? greens.map((one) => (one?.sure ? one : null)) : greens; // grass stays next to a green screen
  const cropped = (image) => { // after looking for the green, because the edges tell about that
    const { x, y, width, height } = cropOf(firsts[0].crop, image);
    return createImageBitmap(image, x, y, width, height);
  };
  return { still: stills[0] && await cropped(stills[0]), cut: found[0] && await cropped(found[0].cut), backdrops: new Map(firsts.flatMap(({ file }, i) => (found[i] ? [[file, found[i].backdrop]] : []))) };
}

// What a panel shows of its video.
const pictureOn = ({ still, cut, isCut }) => (isCut && cut) || still;

async function toggleCutOut(id) {
  if (editing === id) return change({ cutOut: !edit.cutOut }); // else saving the edit would undo it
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
