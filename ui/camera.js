// The picture on the video board, which is also the one that other people see.
const FRAMES = 30; // in a second

function createCamera({ canvas }) {
  const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  let video = null; // { element, place, follow }
  let timer = null;

  function draw() {
    context.fillStyle = '#000';
    context.fillRect(0, 0, FRAME.width, FRAME.height);
    if (!video) return;
    const { element, place, follow } = video;
    follow();
    if (element.readyState < 2) return; // there is no picture yet
    const { x, y, width, height } = boxOf(place, { width: element.videoWidth, height: element.videoHeight });
    context.drawImage(element, x, y, width, height);
  }

  // A timer, because a window that is minimized gets no animation frames.
  function run() {
    const needed = Boolean(video);
    if (needed === Boolean(timer)) return;
    clearInterval(timer);
    timer = needed ? setInterval(draw, 1000 / FRAMES) : null;
  }

  return {
    // Puts a video in its place. `follow` is called before every frame.
    show(element, place, follow) {
      video = { element, place, follow };
      draw();
      run();
    },
    clear() {
      video = null;
      draw();
      run();
    },
  };
}
