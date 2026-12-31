// Finding sounds and videos on YouTube. What is added goes to the board that the user came from. `el`, `clock` and `seek` are in editor.js, the rest of the window is in board.js.
const SHORT = 60; // seconds. Longer videos need a pin
const ATTEMPTS = 3; // to get an address that plays: one, a new one, and one that is found more thoroughly

// Only the user hears it, like the timeline. It never goes to the virtual mic.
const preview = new Audio();
const scene = el('watch'); // its picture, which YouTube has apart from it
const player = el('player');
let looking = 0; // counts searches, so that a slow one cannot replace the results of a newer one
let fetching = 0; // downloads that an update of the app must wait for
let pinning = false; // the part around the pin is on its way
let listening = null; // { video, row, attempt } of the player
let results = []; // of the last search
let shownFor = null; // the board that the rows of these results add to

const long = (seconds) => {
  const whole = Math.floor(seconds);
  return whole < 3600 ? clock(whole, 0) : `${Math.floor(whole / 3600)}:${clock(whole % 3600, 0).padStart(5, '0')}`;
};

function say(button, text, { title }) {
  button.textContent = text;
  button.ariaLabel = `${text} ${title}`;
}

async function busyWith(work) {
  fetching++;
  tellBusy();
  try {
    return await work();
  } finally {
    fetching--;
    tellBusy();
  }
}

// ---- Getting yt-dlp ----

async function openYoutube() {
  go('youtube');
  if (shownFor !== tab) showResults();
  const ready = await run('youtube-ready');
  el('tools').hidden = ready !== false;
  el('find').hidden = !ready;
  if (view === 'youtube') el(ready ? 'wanted' : 'get-tools').focus();
}

el('get-tools').addEventListener('click', async () => {
  showProblem();
  el('get-tools').disabled = true;
  el('get-tools').textContent = 'Downloading, 0%';
  await busyWith(() => run('youtube-tools'));
  el('get-tools').disabled = false;
  el('get-tools').textContent = 'Download';
  if (view === 'youtube' && await app.run('youtube-ready')) openYoutube();
});
app.on('youtube-tools', (percent) => { if (el('get-tools').disabled) el('get-tools').textContent = `Downloading, ${percent}%`; });

// ---- Searching ----

el('find').addEventListener('submit', async (event) => {
  event.preventDefault();
  const text = el('wanted').value.trim();
  if (!text) return;
  const look = ++looking;
  closePlayer();
  showProblem();
  el('finding').textContent = 'Searching';
  results = [];
  showResults();
  try {
    const videos = await app.run('youtube-search', text);
    if (look !== looking) return;
    el('finding').textContent = videos.length ? '' : 'Nothing found';
    results = videos;
    showResults();
  } catch (error) {
    if (look !== looking) return;
    el('finding').textContent = '';
    showProblem(error.message);
  }
});

function showResults() {
  closePlayer();
  shownFor = tab;
  el('found').replaceChildren(...results.map(createResult));
}

const toListen = () => (shownFor === 'videos' ? 'Watch' : 'Listen');

function createResult(video) {
  const row = el('video').content.firstElementChild.cloneNode(true);
  const button = row.querySelector('.add');
  row.querySelector('img').src = `https://i.ytimg.com/vi/${video.id}/mqdefault.jpg`;
  row.querySelector('.title').textContent = row.querySelector('.title').title = video.title;
  row.querySelector('.note').textContent = video.channel;
  row.querySelector('time').textContent = long(video.seconds);
  button.hidden = video.seconds > SHORT;
  say(button, 'Add', video);
  button.addEventListener('click', async () => {
    button.disabled = true;
    say(button, 'Adding', video);
    const to = tab;
    const added = await addVideo(video, null, to);
    button.disabled = false;
    say(button, added ? 'Add again' : 'Add', video);
    if (added) showToast(`Added ${added.name}${added.cutOut ? ' without its green background' : ''}`, 'Go to the board', () => (editing ? leaveEditor() : go(to)));
  });
  say(row.querySelector('.listen'), toListen(), video);
  row.querySelector('.listen').addEventListener('click', () => (listening?.row === row ? closePlayer() : listen(video, row)));
  return row;
}

// Adds the minute around the pin, or all of a short video, to one of the boards. Brings the new sound or video, or nothing when that failed.
async function addVideo(video, pin, to) {
  const ofVideo = to === 'videos';
  showProblem();
  try {
    return await busyWith(async () => {
      const part = await app.run('youtube-part', video.id, pin, ofVideo);
      // The file says that it is as long as the whole video, so its length is not looked at.
      const added = await importFile(new File([part.bytes], `${video.title}.m4a`), 0, ofVideo);
      const clip = wholeFile(added, { in: part.in, out: Math.min(part.out, added.buffer.duration), ...(ofVideo && { picture: { file: part.picture, shift: part.shift } }) });
      const sound = { id: crypto.randomUUID(), name: added.name, keys: '', volume: NEW_VOLUME, lanes: 1, clips: [clip], ...(ofVideo && await newPlace(clip)) };
      await app.run('save-sound', sound);
      return { ...sound, pin: part.pin };
    });
  } catch (error) {
    showProblem(error.message);
    return null;
  }
}

// ---- Watching or listening, before adding a video or to find the place for the pin ----

function closePlayer() {
  if (!listening) return;
  say(listening.row.querySelector('.listen'), toListen(), listening.video);
  listening = null;
  player.hidden = true;
  for (const each of [preview, scene]) {
    each.removeAttribute('src');
    each.load(); // stops the download too
  }
}

const hush = () => preview.pause();

async function listen(video, row) {
  closePlayer();
  showProblem();
  const mine = listening = { video, row, attempt: 0 };
  say(row.querySelector('.listen'), 'Close', video);
  row.append(player);
  const short = video.seconds <= SHORT; // is added whole
  Object.assign(el('place'), { max: video.seconds, step: short ? 0.1 : 1, value: 0 });
  el('drop-pin').hidden = short;
  player.hidden = false;
  player.scrollIntoView({ block: 'nearest' });
  await load(mine);
}

async function load(mine) {
  player.classList.add('loading');
  showPlayer();
  try {
    const { sound, picture } = await app.run('youtube-listen', mine.video.id, mine.attempt);
    if (listening !== mine) return; // closed meanwhile
    preview.src = sound;
    scene.hidden = !picture;
    if (picture) scene.src = picture;
    preview.currentTime = el('place').valueAsNumber;
    if (view === 'youtube') preview.play().catch(() => {}); // `error` below tells
  } catch (error) {
    if (listening !== mine) return;
    closePlayer();
    showProblem(error.message);
  }
}

function showPlayer() {
  if (!listening) return;
  const loading = player.classList.contains('loading');
  const paused = preview.paused;
  el('hear').disabled = el('place').disabled = loading;
  el('drop-pin').disabled = loading || pinning;
  el('drop-pin').textContent = pinning ? 'Getting it' : 'Pin';
  el('hear').ariaLabel = el('hear').title = paused ? 'Play' : 'Pause';
  el('hear').querySelector('path').setAttribute('d', paused ? 'M8 5v14l11-7z' : 'M7 5h3v14H7zM14 5h3v14h-3z');
  el('heard').textContent = loading ? 'Loading' : long(el('place').valueAsNumber);
  el('place').ariaValueText = long(el('place').valueAsNumber);
}

preview.addEventListener('canplay', () => {
  player.classList.remove('loading');
  showPlayer();
});
preview.addEventListener('play', showPlayer);
preview.addEventListener('pause', showPlayer);

// The picture follows the sound. It catches up by playing faster: looking for its place takes long over the internet, and then it is late again.
function follow() {
  const behind = preview.currentTime - scene.currentTime;
  if (preview.paused || preview.seeking || Math.abs(behind) > 3) scene.currentTime = preview.currentTime;
  else scene.playbackRate = between(1 + behind, 0.5, 2);
}
preview.addEventListener('playing', () => scene.play().catch(() => {}));
for (const name of ['pause', 'waiting']) preview.addEventListener(name, () => scene.pause());
for (const name of ['pause', 'seeking', 'timeupdate']) preview.addEventListener(name, follow);
scene.addEventListener('error', () => {
  if (!listening || !scene.hasAttribute('src')) return;
  if (listening.attempt) scene.hidden = true; // the sound is enough to find a place
  else load(Object.assign(listening, { attempt: 1 }));
});

preview.addEventListener('timeupdate', () => {
  if (!listening || preview.seeking || player.classList.contains('loading')) return;
  el('place').value = preview.currentTime;
  showPlayer();
});
preview.addEventListener('error', () => {
  if (!listening || !preview.hasAttribute('src')) return;
  if (++listening.attempt < ATTEMPTS) return void load(listening); // addresses expire, and YouTube refuses some
  closePlayer();
  showProblem('YouTube did not play this video. Try again later');
});

el('hear').addEventListener('click', () => (preview.paused ? preview.play().catch(() => {}) : preview.pause()));
el('place').addEventListener('input', () => {
  preview.currentTime = el('place').valueAsNumber;
  showPlayer();
});
el('drop-pin').addEventListener('click', async () => {
  const { video } = listening;
  const to = tab;
  const pin = Math.min(el('place').valueAsNumber, video.seconds);
  pinning = true;
  preview.pause();
  showPlayer();
  const added = await addVideo(video, pin, to);
  pinning = false;
  showPlayer();
  if (!added || view !== 'youtube') return; // the user went elsewhere: it is on the board
  closePlayer();
  go(to); // where the timeline opens from, and goes back to
  show(await app.run('state')); // the new one may still be on its way here
  await openEditor(added.id);
  if (editing === added.id) seek(added.pin);
});
