// Shows the pictures of a timeline in step with a clock, which is its sound.
const LATE = 0.1; // seconds that a picture may be away from the sound. Up to there it plays a little faster or slower to get back
const PATIENCE = 500; // milliseconds that the sound waits for the first picture

// The sound goes through the mixer, so this has none.
function createFilm() {
  const film = document.createElement('video');
  film.muted = true;
  film.preload = 'auto';
  film.crossOrigin = 'anonymous'; // else the pixels cannot be read
  return film;
}
const addressOf = (file) => `library://files/${file}`;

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

// `onSeeked` hears when a film has found its place, which can be another one than is wanted by then.
function createReel(onSeeked = () => {}) {
  // They take turns: one is shown, and the other waits at the start of the next shot. So a cut is as quick as any other frame.
  const films = [createFilm(), createFilm()];
  let [film, other] = films;
  let clips = null;
  let shots = [];
  let last = 0; // the time of the last look
  for (const each of films) each.addEventListener('seeked', onSeeked);

  // The very end still belongs to the last shot.
  const shotAt = (time) => shots.find(({ from, to }) => time >= from && time < to) ?? shots.find(({ to }) => Math.abs(time - to) < 0.02);

  function rest() {
    films.forEach((each) => each.pause());
  }

  function start(next) {
    rest();
    [shots, last] = [next, 0];
    for (const each of films) each.shot = null; // the one that it is for
  }

  function aim(at, shot, time) {
    const address = addressOf(shot.file);
    const wanted = shot.at + time - shot.from;
    if (at.src !== address || at.error) at.src = address;
    if (Math.abs(at.currentTime - wanted) > 0.001) at.currentTime = wanted;
    at.shot = shot;
  }

  return {
    films,

    // Shows other clips from now on.
    set(next) {
      if (clips === next) return;
      clips = next;
      const found = shotsOf(clips);
      const places = (list) => JSON.stringify(list.map(({ crop, ...shot }) => shot));
      if (places(found) !== places(shots)) return start(found);
      found.forEach(({ crop }, i) => { shots[i].crop = crop; }); // which the films have nothing to do with
    },

    // Goes to the start, and waits until the picture there can play.
    async open(next) {
      clips = next;
      start(shotsOf(clips));
      const shot = shotAt(0);
      if (!shot) return;
      film.shot = shot;
      await cue(film, addressOf(shot.file), shot.at, 3, PATIENCE);
    },

    // What to show at `time`: { film, file, crop }, or null when there is no picture then. Asked again and again while it plays.
    at(time, { playing = true, loop = false } = {}) {
      const shot = shotAt(time);
      if (playing && time < last - LATE) film.shot = null; // a loop went back to its start, where the other film waits
      last = time;
      if (shot && film.shot !== shot) {
        if (other.shot === shot) [film, other] = [other, film];
        else aim(film, shot, time);
        other.pause();
        other.shot = null;
      }
      if (!shot || !playing) film.pause();
      if (shot) {
        const behind = Math.min(shot.at + time - shot.from, film.duration || Infinity) - film.currentTime;
        if (playing && film.paused && !film.ended) film.play().catch(() => {}); // the sound plays anyway
        if (!film.seeking && (!playing || !film.ended)) {
          if (Math.abs(behind) > (playing ? LATE : 0.001)) film.currentTime += behind;
          else if (playing) film.playbackRate = 1 + behind * 2;
        }
      }
      const next = playing && (shots.find(({ from }) => from > time) ?? (loop && shots[0]));
      if (next && other.shot !== next) aim(other, next, next.from);
      return shot ? { film, file: shot.file, crop: shot.crop } : null;
    },

    rest,

    close() {
      clips = null;
      start([]);
      for (const each of films) {
        each.removeAttribute('src');
        each.load(); // closes the file
      }
    },
  };
}

if (typeof module !== 'undefined') module.exports = { createReel };
