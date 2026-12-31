// The picture on the video board: a video over the webcam. While the camera is on, other people see it too.
const FRAMES = 30; // in a second

// Draws a part of a film on a canvas, without its background. Brings false when the film had no picture yet.
function drawCutOut(context, film, { x, y, width, height }, backdrop, wide, high) {
  const { canvas } = context;
  [canvas.width, canvas.height] = [Math.ceil(wide), Math.ceil(high)]; // which also empties it
  context.drawImage(film, x, y, width, height, 0, 0, canvas.width, canvas.height);
  const picture = context.getImageData(0, 0, canvas.width, canvas.height);
  const isThere = picture.data[3] > 0;
  cutOut(picture.data, backdrop);
  context.putImageData(picture, 0, 0);
  return isThere;
}

// `onFrame` gets every picture while the camera is on, as NV12, always in the same bytes. `onLost` is for a webcam that is unplugged.
function createCamera({ canvas, onFrame, onLost }) {
  const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  let look = null; // tells what to draw, while there is a video
  const cutting = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  let timer = null;
  const webcam = document.createElement('video');
  webcam.muted = true;
  const bytes = new Uint8Array(FRAME.width * FRAME.height * 1.5);
  let on = false;
  let turns = 0; // a webcam can take seconds to open. When it does, only the last start or stop counts

  function draw() {
    context.fillStyle = '#000';
    context.fillRect(0, 0, FRAME.width, FRAME.height);
    if (webcam.readyState >= 2) {
      const { x, y, width, height } = coverOf({ width: webcam.videoWidth, height: webcam.videoHeight });
      context.drawImage(webcam, x, y, width, height, 0, 0, FRAME.width, FRAME.height);
    }
    if (look) drawVideo(look());
    if (!on) return;
    toNV12(context.getImageData(0, 0, FRAME.width, FRAME.height).data, FRAME.width, FRAME.height, bytes);
    onFrame(bytes);
  }

  function drawVideo({ element, crop, place, backdrop }) {
    if (!element || element.readyState < 2) return; // there is no picture, or not yet
    const part = cropOf(crop, { width: element.videoWidth, height: element.videoHeight });
    const { x, y, width, height } = boxOf(place, part);
    if (!backdrop) return context.drawImage(element, part.x, part.y, part.width, part.height, x, y, width, height);
    drawCutOut(cutting, element, part, backdrop, width, height);
    context.drawImage(cutting.canvas, x, y, width, height);
  }

  // A timer, because a window that is minimized gets no animation frames.
  function run() {
    const needed = on || Boolean(look);
    if (needed === Boolean(timer)) return;
    clearInterval(timer);
    timer = needed ? setInterval(draw, 1000 / FRAMES) : null;
  }

  function closeWebcam() {
    webcam.srcObject?.getTracks().forEach((track) => track.stop());
    webcam.srcObject = null;
  }

  return {
    // Opens the webcam, waits for `begin`, and goes on. Also for another webcam while it is on. Without one it is black behind the videos.
    // Brings false when a later start or stop came in between.
    async start(deviceId, begin) {
      const turn = ++turns;
      closeWebcam();
      try {
        if (deviceId) {
          const stream = await navigator.mediaDevices.getUserMedia({
            video: { deviceId: { exact: deviceId }, width: { ideal: FRAME.width }, height: { ideal: FRAME.height }, frameRate: { ideal: FRAMES } },
          });
          if (turn !== turns) {
            stream.getTracks().forEach((track) => track.stop());
            return false;
          }
          stream.getVideoTracks()[0].addEventListener('ended', () => { // not when it is closed here
            closeWebcam();
            onLost();
          });
          webcam.srcObject = stream;
          await webcam.play();
        }
        if (turn === turns) await begin();
      } catch (error) {
        if (turn === turns) throw error;
      }
      if (turn !== turns) return false;
      on = true;
      run();
      return true;
    },
    stop() {
      turns++;
      on = false;
      closeWebcam();
      draw();
      run();
    },
    isOn: () => on,

    // `next` is asked before every frame for the video element, its crop, its place, and the color of the background to remove, if any.
    show(next) {
      look = next;
      draw();
      run();
    },
    clear() {
      look = null;
      draw();
      run();
    },
  };
}

if (typeof module !== 'undefined') module.exports = { createCamera };
