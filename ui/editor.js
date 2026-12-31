// The timeline, where one sound or video is edited. The rest of the window, with `state`, `view`, `soundOf` and `go`, is in board.js.
const el = (id) => document.getElementById(id);

const RULER = 28;
const LANE = 96;
const MOST_LANES = 8;
const BLOCK = 256; // samples that share one peak
const ZOOM = { least: 4, most: 2000 }; // pixels a second
const EDGE = 7; // pixels at the end of a clip that trim it
const REACH = 8; // pixels from which it snaps

const NOTHING = { lanes: 1, clips: [] };

let editing = null; // the id of what is on the timeline, while it is open
let edit = NOTHING; // as it is on the timeline
let saved = edit;
let past = [];
let future = [];
let selected = [];
let tool = 'select';
let snapping = true;
let zoom = 100;
let playhead = 0;
let playing = null; // { sources, from, at }
let drag = null;
const buffers = new Map(); // file -> its sound
const peaks = new Map(); // file -> lowest and highest value of every block
const clipEls = new Map();

// The picture at the playhead, when it is a video.
const screenReel = createReel(() => { if (editing) draw(); });
el('screen').prepend(...screenReel.films);
let cropping = false; // while the frame for that is over it
let backdrops = new Map(); // file -> the green around the edges of its picture
const cutPicture = el('cut-picture').getContext('2d', { willReadFrequently: true }); // over the film, when its background is removed

// Only the user hears the editor. It never goes to the virtual mic.
const speakers = new AudioContext({ sampleRate: RATE });
speakers.suspend(); // until it plays

// ---- Editing ----

const edited = () => soundOf(editing);
const isVideo = () => Boolean(edited()?.place);
const chosen = () => edit.clips.filter(({ id }) => selected.includes(id));
const fileLength = ({ file }) => buffers.get(file).duration;
const isChanged = () => JSON.stringify(edit) !== JSON.stringify(saved);

// Every change goes through here, so that it can be undone.
function change(next) {
  next = { ...edit, ...next };
  if (JSON.stringify(next) === JSON.stringify(edit)) return;
  past.push(edit);
  future = [];
  showEdit(next);
}

function showEdit(next) {
  edit = next;
  selected = selected.filter((id) => edit.clips.some((clip) => clip.id === id));
  if (playing) play(); // from here, with the change
  showEditor();
}

function undo() {
  if (!past.length) return;
  future.push(edit);
  showEdit(past.pop());
}
function redo() {
  if (!future.length) return;
  past.push(edit);
  showEdit(future.pop());
}

function erase(ripple) {
  change({ clips: remove(edit.clips, selected, ripple) });
}

// Cuts the selected clips at the playhead, or whatever is under it when none is.
function cutAtPlayhead(all) {
  const under = chosen().filter((clip) => playhead > clip.start && playhead < end(clip));
  change({ clips: all || !under.length ? cut(edit.clips, playhead) : under.reduce((clips, { lane }) => cut(clips, playhead, lane), edit.clips) });
}

// In a video, a file with a picture brings that too.
async function importClip(file, ofVideo) {
  if (!ofVideo || await pictureIn(file) === null) {
    const added = await importFile(file, undefined, ofVideo);
    return { clip: wholeFile(added), buffer: added.buffer };
  }
  const { clip } = await importVideo(file);
  return { clip, buffer: (await loadFiles([clip])).get(clip.file) };
}

async function addClips(files, at = null, lane = 0) {
  const id = editing;
  const problems = [];
  document.body.classList.add('busy');
  for (const file of files) {
    try {
      const { clip: added, buffer } = await importClip(file, isVideo());
      while (drag) await new Promise((resolve) => { setTimeout(resolve, 50); }); // it ends with the edit that it began with
      if (editing !== id) break; // closed meanwhile
      keep(added.file, buffer);
      const clip = { ...added, lane, start: at ?? duration(edit.clips.filter((other) => other.lane === lane)) };
      if (at !== null) at = end(clip);
      selected = [clip.id];
      change({ clips: drop(edit.clips, [clip]) });
      if (end(clip) * zoom > el('scroller').scrollLeft + el('scroller').clientWidth) fit(); // so that it can be seen
    } catch (error) {
      problems.push(error.message);
    }
  }
  document.body.classList.remove('busy');
  if (editing === id && isVideo()) findBackdrops();
  if (problems.length) showProblem(problems.join('. '));
}

// ---- Playing ----

const now = () => (playing ? Math.max(playing.from, playing.from + speakers.currentTime - playing.at) : playhead);

function pause() {
  if (!playing) return;
  playhead = Math.min(now(), Math.max(duration(edit.clips), playing.from));
  playing.sources.forEach((source) => source.stop());
  playing = null;
  showPlay();
}

function play() {
  pause();
  const length = duration(edit.clips);
  if (!length) return;
  if (playhead >= length - 0.005) playhead = 0;
  speakers.resume();
  stretchAll(edit.clips, buffers);
  const at = speakers.currentTime + 0.02;
  playing = { sources: schedule(speakers, speakers.destination, edit.clips, buffers, playhead, at), from: playhead, at };
  const session = playing;
  requestAnimationFrame(function follow() {
    if (playing !== session) return;
    if (now() >= duration(edit.clips)) {
      pause();
    } else {
      const x = now() * zoom - el('scroller').scrollLeft;
      if (x < 0 || x > el('scroller').clientWidth) el('scroller').scrollLeft = now() * zoom - 40;
      requestAnimationFrame(follow);
    }
    draw();
  });
  showPlay();
}

function showPlay() {
  el('play').ariaLabel = playing ? 'Pause' : 'Play';
  el('play').querySelector('path').setAttribute('d', playing ? 'M7 5h3v14H7zM14 5h3v14h-3z' : 'M8 5v14l11-7z');
}

function seek(time) {
  const wasPlaying = Boolean(playing);
  pause();
  playhead = Math.max(0, time);
  if (wasPlaying && playhead < duration(edit.clips)) play();
  draw();
}

// ---- Drawing ----

function keep(file, buffer) {
  buffers.set(file, buffer);
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) => buffer.getChannelData(channel));
  const blocks = new Float32Array(Math.ceil(buffer.length / BLOCK) * 2);
  for (let block = 0; block < blocks.length / 2; block++) [blocks[block * 2], blocks[block * 2 + 1]] = extremes(channels, block * BLOCK, (block + 1) * BLOCK);
  peaks.set(file, { channels, blocks });
}

function extremes(channels, from, to) {
  let low = 0;
  let high = 0;
  for (const samples of channels) {
    for (let i = from; i < Math.min(to, samples.length); i++) {
      if (samples[i] < low) low = samples[i];
      else if (samples[i] > high) high = samples[i];
    }
  }
  return [low, high];
}

function peakBetween({ channels, blocks }, from, to) {
  if (to - from < BLOCK * 2) return extremes(channels, Math.floor(from), Math.max(Math.floor(from) + 1, Math.ceil(to)));
  let low = 0;
  let high = 0;
  for (let block = Math.floor(from / BLOCK); block < Math.min(to / BLOCK, blocks.length / 2); block++) {
    low = Math.min(low, blocks[block * 2]);
    high = Math.max(high, blocks[block * 2 + 1]);
  }
  return [low, high];
}

const clock = (time, digits) => `${Math.floor(time / 60)}:${(time % 60).toFixed(digits).padStart(digits ? 3 + digits : 2, '0')}`;

// The ruler, the waveforms and the playhead, for the part of the timeline that is in view.
function draw() {
  const { clientWidth: width, clientHeight: height, scrollLeft, scrollTop } = el('scroller');
  const canvas = el('drawing');
  const [wide, high] = [Math.round(width * devicePixelRatio), Math.round(height * devicePixelRatio)];
  if (canvas.width !== wide || canvas.height !== high) Object.assign(canvas, { width: wide, height: high });
  Object.assign(canvas.style, { width: `${width}px`, height: `${height}px` }); // else it is too large on a screen that Windows scales
  const context = canvas.getContext('2d');
  context.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  context.clearRect(0, 0, width, height);

  for (const clip of edit.clips) {
    const left = clip.start * zoom - scrollLeft;
    const right = end(clip) * zoom - scrollLeft;
    const middle = RULER + clip.lane * LANE + LANE / 2 + 9 - scrollTop;
    const source = peaks.get(clip.file);
    if (!source) continue;
    const pixel = 1 / devicePixelRatio; // of the screen, else the wave gets stripes at 125% and 150%
    context.fillStyle = selected.includes(clip.id) ? '#f0c987' : '#b98f4c';
    for (let x = Math.max(0, Math.ceil(left / pixel) * pixel); x < Math.min(width, right - 1); x += pixel) {
      const from = clip.in * RATE + (x - left) * RATE / zoom;
      const [low, top] = peakBetween(source, from, from + pixel * RATE / zoom).map((level) => Math.max(-1, Math.min(1, level * clip.gain)) * (LANE / 2 - 16));
      context.fillRect(x, middle - top, pixel, Math.max(1, top - low));
    }
  }

  context.fillStyle = '#0b0b0c';
  context.fillRect(0, 0, width, RULER);
  context.fillStyle = '#2a2a2c';
  context.fillRect(0, RULER - 1, width, 1);
  const step = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300].find((seconds) => seconds * zoom >= 72) ?? 600;
  context.font = '11px "Instrument Sans"';
  for (let tick = Math.floor(scrollLeft / zoom / step) * 5; tick * step / 5 * zoom - scrollLeft < width; tick++) {
    const x = Math.round(tick * step / 5 * zoom - scrollLeft);
    const labelled = tick % 5 === 0;
    context.fillStyle = labelled ? '#5a5956' : '#333336';
    context.fillRect(x, RULER - (labelled ? 9 : 5), 1, labelled ? 9 : 5);
    context.fillStyle = '#a8a7a3';
    if (labelled) context.fillText(clock(tick * step / 5, step < 0.1 ? 2 : step < 1 ? 1 : 0), x + 4, 13);
  }

  const x = Math.round(now() * zoom - scrollLeft);
  context.fillStyle = '#f4f2ee';
  context.fillRect(x, RULER - 12, 1, height);
  context.beginPath();
  context.roundRect(Math.max(0, x - 5), RULER - 14, 11, 12, [2, 2, 5, 5]);
  context.fill();
  el('time').textContent = `${clock(now(), 2)} / ${clock(duration(edit.clips), 2)}`;
  if (isVideo()) showPicture();
}

function showPicture() {
  screenReel.set(edit.clips);
  const { film, file, crop = WHOLE } = screenReel.at(now(), { playing: Boolean(playing) }) ?? {};
  const backdrop = edit.cutOut && backdrops.get(file);
  for (const each of screenReel.films) each.classList.toggle('shown', each === film);
  el('screen').classList.toggle('cropping', cropping);
  el('screen').classList.toggle('cut-out', Boolean(backdrop));
  el('cropping').hidden = !cropping || !film?.videoWidth;
  if (!film) return;
  const sides = [crop.y, 1 - crop.x - crop.width, 1 - crop.y - crop.height, crop.x];
  film.style.objectViewBox = cropping ? '' : `inset(${sides.map((side) => `${Math.max(0, side) * 100}%`).join(' ')})`;
  const part = cropping ? WHOLE : crop;
  const { left, top, width, height } = filmBox(film, part);
  film.style.clipPath = cropping ? '' : `inset(${top}px ${left}px)`; // else what was cut off still shows next to it
  if (backdrop) {
    const small = Math.min(1, 640 / width); // enough to see it, and quick in a large window
    const isThere = film.readyState >= 2 && drawCutOut(cutPicture, film, cropOf(part, { width: film.videoWidth, height: film.videoHeight }), backdrop, width * small, height * small);
    Object.assign(el('cut-picture').style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
    if (!isThere) requestAnimationFrame(() => { if (editing) draw(); }); // a film tells when it has jumped, but not when it is ready to be drawn
  }
  if (!cropping) return;
  Object.assign(el('cropping').style, { left: `${left + crop.x * width}px`, top: `${top + crop.y * height}px`, width: `${crop.width * width}px`, height: `${crop.height * height}px` });
}

// Looks for green around the edges of what is on the timeline.
async function findBackdrops() {
  const id = editing;
  const found = await lookAt(edit.clips).catch(() => null); // a picture that is missing has none
  if (!found || editing !== id) return;
  backdrops = found.backdrops;
  showEditor();
}

// Where a film is on the screen, when `crop` is the part of it that is shown.
function filmBox({ videoWidth, videoHeight, offsetLeft, offsetTop, clientWidth, clientHeight }, crop = WHOLE) {
  const part = cropOf(crop, { width: videoWidth, height: videoHeight });
  const scale = Math.min(clientWidth / part.width, clientHeight / part.height);
  const [width, height] = [part.width * scale, part.height * scale];
  return { left: offsetLeft + (clientWidth - width) / 2, top: offsetTop + (clientHeight - height) / 2, width, height };
}

function showEditor() {
  const { clips, lanes } = edit;
  const width = Math.max(el('scroller').clientWidth, duration(clips) * zoom + el('scroller').clientWidth * 0.5);
  el('content').style.width = `${width}px`;
  el('content').style.height = `${RULER + lanes * LANE}px`;
  document.querySelector('.timeline').dataset.lanes = lanes;

  const laneEls = [...document.querySelectorAll('.lane')];
  laneEls.slice(lanes).forEach((lane) => lane.remove());
  for (let lane = laneEls.length; lane < lanes; lane++) {
    const made = document.createElement('div');
    made.className = 'lane';
    made.style.top = `${RULER + lane * LANE}px`;
    made.style.height = `${LANE}px`;
    el('content').append(made);
  }
  el('heads').replaceChildren(...Array.from({ length: lanes }, (_, lane) => {
    const head = document.createElement('div');
    head.className = 'lane-head';
    head.style.top = `${RULER + lane * LANE - el('scroller').scrollTop}px`;
    head.style.height = `${LANE}px`;
    head.innerHTML = '<span></span><button class="icon" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 7L7 17M7 7l10 10"/></svg></button>';
    head.firstElementChild.textContent = lane + 1;
    head.lastElementChild.ariaLabel = `Remove lane ${lane + 1}`;
    head.lastElementChild.title = 'Remove this lane and its clips';
    head.lastElementChild.addEventListener('click', () => change({ clips: removeLane(edit.clips, lane), lanes: edit.lanes - 1 }));
    return head;
  }));

  for (const [id, clipEl] of clipEls) {
    if (clips.some((clip) => clip.id === id)) continue;
    clipEl.remove();
    clipEls.delete(id);
  }
  for (const clip of clips) {
    if (!clipEls.has(clip.id)) {
      const made = document.createElement('div');
      made.className = 'clip';
      made.dataset.id = clip.id;
      made.innerHTML = '<span class="label"></span>';
      el('content').append(made);
      clipEls.set(clip.id, made);
    }
    const clipEl = clipEls.get(clip.id);
    clipEl.style.left = `${clip.start * zoom}px`;
    clipEl.style.width = `${Math.max(2, (clip.out - clip.in) * zoom - 1)}px`;
    clipEl.style.top = `${RULER + clip.lane * LANE + 4}px`;
    clipEl.style.height = `${LANE - 9}px`;
    clipEl.classList.toggle('selected', selected.includes(clip.id));
    clipEl.firstElementChild.textContent = `${clock(clip.out - clip.in, 2)}${clip.pitch ? `\u2002${signed(clip.pitch)}` : ''}`;
  }

  el('empty').hidden = clips.length > 0;
  el('select').ariaPressed = tool === 'select';
  el('razor').ariaPressed = tool === 'razor';
  el('snap').ariaPressed = snapping;
  el('crop').ariaPressed = cropping;
  el('crop').disabled = !clips.some(({ picture }) => picture);
  const hasGreen = clips.some(({ picture }) => backdrops.has(picture?.file));
  el('cut-out').disabled = !hasGreen;
  el('cut-out').ariaPressed = hasGreen && edit.cutOut;
  el('scroller').dataset.tool = tool;
  el('undo').disabled = !past.length;
  el('redo').disabled = !future.length;
  el('delete').disabled = !selected.length;
  el('add-lane').disabled = lanes >= MOST_LANES;
  el('save').disabled = el('save-new').disabled = !clips.length;
  el('clip-knobs').classList.toggle('off', !selected.length);
  if (selected.length) clipKnobs.forEach((show) => show(chosen()[0]));
  el('zoom').value = Math.log(zoom / ZOOM.least) / Math.log(ZOOM.most / ZOOM.least);
  draw();
}

function setZoom(to, x = Math.min(Math.max(now() * zoom - el('scroller').scrollLeft, 0), el('scroller').clientWidth)) {
  const time = (el('scroller').scrollLeft + x) / zoom;
  zoom = Math.min(ZOOM.most, Math.max(ZOOM.least, to));
  showEditor();
  el('scroller').scrollLeft = time * zoom - x;
  draw();
}
const fit = () => {
  setZoom((el('scroller').clientWidth - 48) / (duration(edit.clips) || 10));
  el('scroller').scrollLeft = 0;
};

// ---- The knobs for the selected clips. Half a turn is as recorded ----

const signed = (semitones) => `${semitones > 0 ? '+' : ''}${semitones}`.replace('-', '\u2212');
let beforeKnob = null; // the edit before the knob was touched, which is where Undo goes back to

// `of` is what a turn makes of a clip, `turnOf` the turn that a clip has.
function addClipKnob(label, { of, turnOf, text }) {
  const knob = createKnob({
    label: `Clip ${label.toLowerCase()}`, value: 0.5, reset: 0.5, text,
    onInput: (turn) => {
      beforeKnob ??= edit;
      edit = { ...edit, clips: edit.clips.map((clip) => (selected.includes(clip.id) ? { ...clip, ...of(turn) } : clip)) };
      showEditor();
    },
    onChange: () => {
      const next = edit;
      edit = beforeKnob ?? edit;
      beforeKnob = null;
      change(next);
      showEditor(); // a knob that was let go between two steps goes to the nearest
    },
  });
  const name = document.createElement('span');
  name.textContent = label;
  el('clip-knobs').append(name, knob);
  return (clip) => knob.set(turnOf(clip));
}

const gainOf = (turn) => (turn * 2) ** 2; // a full turn is four times as loud
const pitchOf = (turn) => Math.round((turn - 0.5) * 24); // an octave down to an octave up
const clipKnobs = [
  addClipKnob('Pitch', { of: (turn) => ({ pitch: pitchOf(turn) }), turnOf: ({ pitch }) => pitch / 24 + 0.5, text: (turn) => `${signed(pitchOf(turn))} semitones` }),
  addClipKnob('Volume', { of: (turn) => ({ gain: gainOf(turn) }), turnOf: ({ gain }) => Math.sqrt(gain) / 2, text: (turn) => (turn ? `${Math.round(20 * Math.log10(gainOf(turn))) || 0}dB` : 'Off') }),
];

// ---- Cropping: a frame over the picture, around what is kept ----

const seenClip = () => shownAt(edit.clips, now()) ?? shownAt(edit.clips, now() - 0.02); // the very end still shows the last one
const seenFilm = () => document.querySelector('#screen .shown');

// Crops the picture that is seen, in every clip that has it.
// ponytail: so two clips of one video cannot have different crops. The clips can store that, once people ask for it.
function withCrop(crop) {
  const { file } = seenClip().picture;
  const isWhole = crop.width > 0.999 && crop.height > 0.999;
  return edit.clips.map((clip) => (clip.picture?.file === file ? { ...clip, picture: { ...clip.picture, crop: isWhole ? undefined : crop } } : clip));
}

// The black bars in the picture that is seen, as a crop without them. Waits until that picture is there.
async function findBars() {
  const film = seenFilm();
  const context = new OffscreenCanvas(film.videoWidth || 1, film.videoHeight || 1).getContext('2d', { willReadFrequently: true });
  for (let tries = 0; tries < 100; tries++) {
    if (film.readyState >= 2 && !film.seeking) {
      Object.assign(context.canvas, { width: film.videoWidth, height: film.videoHeight });
      context.drawImage(film, 0, 0);
      const pixels = context.getImageData(0, 0, film.videoWidth, film.videoHeight);
      if (pixels.data[3]) return withoutBars(pixels); // else nothing was drawn yet
    }
    await new Promise((resolve) => { setTimeout(resolve, 20); });
  }
  return null;
}

async function toggleCrop() {
  cropping = !cropping;
  if (!cropping) return showEditor();
  if (!seenClip()) seek(Math.min(...shotsOf(edit.clips).map(({ from }) => from)));
  showEditor();
  el('cropping').focus();
  const { id, picture } = seenClip();
  if (picture.crop) return;
  const bars = await findBars();
  if (bars && cropping && !drag && seenClip()?.id === id && !seenClip().picture.crop) change({ clips: withCrop(bars) });
}

// Which sides are under the pointer: [-1, 0] is the left one, [1, 1] the corner at the bottom right, [0, 0] none.
function sidesAt({ clientX, clientY }) {
  const { left, right, top, bottom } = el('cropping').getBoundingClientRect();
  const side = (at, from, to) => {
    const reach = Math.min(14, (to - from) / 3);
    return at < from + reach ? -1 : at > to - reach ? 1 : 0;
  };
  return [side(clientX, left, right), side(clientY, top, bottom)];
}

el('cropping').addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  pause();
  el('cropping').setPointerCapture(event.pointerId);
  drag = { sides: sidesAt(event), crop: seenClip().picture.crop ?? WHOLE, x: event.clientX, y: event.clientY, before: edit };
});
el('cropping').addEventListener('pointermove', (event) => {
  if (!drag) {
    const [across, down] = sidesAt(event);
    el('cropping').style.cursor = across && down ? (across === down ? 'nwse-resize' : 'nesw-resize') : across ? 'ew-resize' : down ? 'ns-resize' : 'move';
    return;
  }
  const { width, height } = filmBox(seenFilm());
  edit = drag.before;
  edit = { ...edit, clips: withCrop(recropped(drag.crop, drag.sides, (event.clientX - drag.x) / width, (event.clientY - drag.y) / height)) };
  draw();
});
el('cropping').addEventListener('lostpointercapture', endDrag);
el('cropping').addEventListener('dblclick', () => change({ clips: withCrop(WHOLE) }));
el('cropping').addEventListener('keydown', (event) => {
  const [right, down] = { ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] }[event.key] ?? [];
  if (right === undefined || drag) return;
  event.preventDefault();
  const sides = event.shiftKey ? [Math.abs(Math.sign(right)), Math.abs(Math.sign(down))] : [0, 0];
  change({ clips: withCrop(recropped(seenClip().picture.crop ?? WHOLE, sides, right, down)) });
});

// ---- The pointer ----

function pointAt(event) {
  const box = el('content').getBoundingClientRect();
  const y = event.clientY - box.top - RULER;
  return { time: Math.max(0, (event.clientX - box.left) / zoom), lane: Math.min(edit.lanes - 1, Math.max(0, Math.floor(y / LANE))) };
}

const snapPoints = (without = []) => [0, now(), ...edit.clips.filter(({ id }) => !without.includes(id)).flatMap((clip) => [clip.start, end(clip)])];
const snapped = (time, points) => (snapping ? snap(time, points, REACH / zoom) : time);

function edgeAt(event) {
  const clipEl = event.target.closest('.clip');
  if (!clipEl || tool === 'razor') return null;
  const box = clipEl.getBoundingClientRect();
  const edge = Math.min(EDGE, box.width / 3);
  return event.clientX < box.left + edge ? 'in' : event.clientX > box.right - edge ? 'out' : null;
}

el('scroller').addEventListener('pointerdown', (event) => {
  const scroller = el('scroller');
  const box = scroller.getBoundingClientRect();
  if (event.button !== 0 || event.clientX > box.left + scroller.clientWidth || event.clientY > box.top + scroller.clientHeight) return; // the scrollbars
  const { time, lane } = pointAt(event);
  scroller.setPointerCapture(event.pointerId);
  if (event.clientY < box.top + RULER) {
    drag = { scrub: true };
    return seek(snapped(time, snapPoints()));
  }
  const id = event.target.closest('.clip')?.dataset.id;
  if (!id) {
    selected = [];
    return showEditor();
  }
  if (tool === 'razor') return change({ clips: cut(edit.clips, snapped(time, snapPoints()), event.shiftKey ? null : lane) });

  const edge = edgeAt(event);
  if (event.shiftKey) selected = selected.includes(id) ? selected.filter((other) => other !== id) : [...selected, id];
  else if (!selected.includes(id) || edge) selected = [id];
  drag = { id, edge, time, lane, x: event.clientX, y: event.clientY, before: edit };
  showEditor();
});

el('scroller').addEventListener('pointermove', (event) => {
  if (!drag) {
    const clipEl = event.target.closest('.clip');
    if (clipEl) clipEl.toggleAttribute('data-edge', Boolean(edgeAt(event)));
    return;
  }
  const { time, lane } = pointAt(event);
  if (drag.scrub) return seek(snapped(time, snapPoints()));
  if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 4) return;
  drag.moved = true;
  const { before, id, edge } = drag;
  edit = before; // each move starts over from where the drag began
  if (edge) {
    const clip = before.clips.find((other) => other.id === id);
    edit = { ...before, clips: trim(before.clips, id, edge, snapped(time, snapPoints([id])), fileLength(clip)) };
  } else if (selected.length) {
    const ends = chosen().flatMap((clip) => [clip.start, end(clip)]);
    const by = snapMove(ends, time - drag.time, snapPoints(selected), snapping ? REACH / zoom : 0);
    edit = { ...before, clips: move(before.clips, selected, by, lane - drag.lane, before.lanes, event.ctrlKey) };
  }
  showEditor();
});

// What was dragged becomes one change.
function endDrag() {
  const { before } = drag ?? {};
  drag = null;
  if (!before || before === edit) return;
  const next = edit;
  edit = before;
  change(next);
}
el('scroller').addEventListener('lostpointercapture', endDrag);

el('scroller').addEventListener('wheel', (event) => {
  event.preventDefault();
  const scroller = el('scroller');
  if (event.ctrlKey || event.altKey) return setZoom(zoom * 1.2 ** -Math.sign(event.deltaY), event.clientX - scroller.getBoundingClientRect().left);
  if (event.shiftKey || event.deltaX || scroller.scrollHeight <= scroller.clientHeight) scroller.scrollLeft += event.deltaX || event.deltaY;
  else scroller.scrollTop += event.deltaY;
}, { passive: false });
el('scroller').addEventListener('scroll', () => {
  [...el('heads').children].forEach((head, lane) => { head.style.top = `${RULER + lane * LANE - el('scroller').scrollTop}px`; });
  draw();
});
new ResizeObserver(() => { if (editing) showEditor(); }).observe(el('scroller'));

// ---- Buttons and keys. The keys are the ones in Premiere Pro ----

const actions = {
  select: () => { tool = 'select'; showEditor(); },
  razor: () => { tool = 'razor'; showEditor(); },
  snap: () => { snapping = !snapping; showEditor(); },
  undo, redo,
  play: () => (playing ? pause() : play()),
  delete: (event) => erase(event.shiftKey),
  'add-audio': () => el('files').click(),
  crop: toggleCrop,
  'cut-out': () => change({ cutOut: !edit.cutOut }),
  'add-lane': () => change({ lanes: Math.min(MOST_LANES, edit.lanes + 1) }),
  save: () => save(false),
  'save-new': () => save(true),
};
for (const [id, work] of Object.entries(actions)) {
  el(id).addEventListener('click', (event) => {
    work(event);
    draw();
  });
}
el('zoom').addEventListener('input', () => setZoom(ZOOM.least * (ZOOM.most / ZOOM.least) ** el('zoom').valueAsNumber));
el('zoom').addEventListener('pointerup', () => el('zoom').blur()); // the arrow keys go back to the playhead

el('title').addEventListener('change', async () => {
  const name = el('title').value.trim();
  try {
    if (name) await app.run('save-sound', { ...edited(), name });
  } catch (error) {
    showProblem(`Not renamed: ${error.message}`);
  }
  if (editing) el('title').value = edited().name;
});

document.addEventListener('keydown', (event) => {
  if (!editing || drag || el('unsaved').open) return;
  if (event.target === el('title')) {
    if (event.key === 'Escape') el('title').value = edited().name;
    if (['Enter', 'Escape'].includes(event.key)) el('title').blur();
    return;
  }
  if (event.target.matches('[role="slider"], input, #cropping') && /^(Arrow|Page|Home|End)/.test(event.key)) return; // it turns with these
  const { ctrlKey, shiftKey } = event;
  const key = `${ctrlKey ? 'Ctrl+' : ''}${event.key.length === 1 ? event.key.toLowerCase() : event.key}`;
  const work = {
    v: actions.select, c: actions.razor, s: actions.snap,
    ' ': actions.play,
    'Ctrl+k': () => cutAtPlayhead(shiftKey),
    'Ctrl+z': shiftKey ? redo : undo, 'Ctrl+y': redo, 'Ctrl+s': () => save(false),
    'Ctrl+a': () => { selected = edit.clips.map(({ id }) => id); showEditor(); },
    Delete: () => erase(shiftKey), Backspace: () => erase(shiftKey),
    Escape: () => { if (cropping) return toggleCrop(); selected = []; showEditor(); },
    Home: () => seek(0), End: () => seek(duration(edit.clips)),
    ArrowLeft: () => seek(now() - (shiftKey ? 0.5 : 0.05)), ArrowRight: () => seek(now() + (shiftKey ? 0.5 : 0.05)),
    ArrowUp: () => seek(Math.max(0, ...snapPoints().filter((time) => time < now() - 0.001))),
    ArrowDown: () => seek(Math.min(...snapPoints().filter((time) => time > now() + 0.001), duration(edit.clips))),
    '=': () => setZoom(zoom * 1.4), '+': () => setZoom(zoom * 1.4), '-': () => setZoom(zoom / 1.4), '\\': fit,
  }[key];
  if (!work) return;
  event.preventDefault();
  work();
  draw();
}, true);

// ---- Opening, saving and leaving ----

async function openEditor(id) {
  const from = view;
  const { clips, lanes, place, cutOut } = soundOf(id);
  document.body.classList.add('busy');
  const files = await loadFiles(clips).catch(() => new Map());
  document.body.classList.remove('busy');
  if (view !== from) return; // the user went elsewhere meanwhile
  files.forEach((buffer, file) => keep(file, buffer));
  editing = id;
  edit = saved = { lanes, clips: clips.filter(({ file }) => files.has(file)).map((clip) => ({ ...clip, pitch: clip.pitch ?? 0 })), ...(place && { cutOut: Boolean(cutOut) }) };
  backdrops = panels.get(id)?.backdrops ?? new Map();
  [past, future, selected, tool, playhead, cropping] = [[], [], [], 'select', 0, false];
  const what = isVideo() ? 'video' : 'sound';
  el('screen').hidden = el('crop').hidden = el('cut-out').hidden = !isVideo();
  if (isVideo() && !panels.get(id)?.backdrops) findBackdrops(); // it was only just added
  el('add-audio').textContent = isVideo() ? 'Add files' : 'Add audio';
  el('empty').textContent = isVideo() ? 'Drop videos or audio here, or press Add files' : 'Drop audio here, or press Add audio';
  el('save-new').textContent = `Save as new ${what}`;
  go('editor');
  if (edit.clips.length < clips.length) showProblem(`A file of this ${what} is missing or damaged`);
  showEditor();
  fit();
}

function closeEditor() {
  pause();
  speakers.suspend();
  screenReel.close();
  editing = null;
  edit = saved = NOTHING;
  buffers.clear();
  peaks.clear();
  go(tab);
  if (closing) app.send('close');
}

let saving = false;
async function save(asNew) {
  const clips = dock(edit.clips); // a sound must not start with silence that the edit left behind
  if (!clips.length || saving) return;
  saving = true;
  try {
    const { sounds, videos } = await app.run('state'); // a new name may still be on its way here
    const list = isVideo() ? videos : sounds;
    const latest = list.find(({ id }) => id === editing);
    if (asNew) await app.run('save-sound', { ...latest, id: crypto.randomUUID(), name: `${latest.name.slice(0, 75)} copy`, keys: '', ...edit, clips }, list.indexOf(latest) + 1);
    else await app.run('save-sound', { ...latest, ...edit, clips });
    closeEditor();
  } catch (error) {
    closing = false;
    showProblem(`Not saved: ${error.message}`);
  }
  saving = false;
}

let closing = false; // the app closes as soon as the user has decided about the edit

function leaveEditor() {
  if (!isChanged()) return closeEditor();
  pause();
  el('unsaved-save').disabled = !edit.clips.length;
  el('unsaved').returnValue = ''; // which Escape leaves as it is
  if (!el('unsaved').open) el('unsaved').showModal();
}

el('unsaved').addEventListener('close', () => {
  const answer = el('unsaved').returnValue;
  if (answer === 'save') save(false);
  else if (answer === 'discard') closeEditor();
  else closing = false;
});

window.addEventListener('beforeunload', (event) => {
  if (!isChanged()) return;
  event.preventDefault();
  closing = true;
  leaveEditor();
});
