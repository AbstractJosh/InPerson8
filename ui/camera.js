// The picture on the video board: a video over the webcam. While the camera is on, other people see it too.
const FRAMES = 30; // in a second

// `onFrame` gets every picture while the camera is on, as NV12, always in the same bytes. `onLost` is for a webcam that is unplugged.
function createCamera({ canvas, onFrame, onLost }) {
  const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  let video = null; // { element, look }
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
    if (video) drawVideo();
    if (!on) return;
    toNV12(context.getImageData(0, 0, FRAME.width, FRAME.height).data, FRAME.width, FRAME.height, bytes);
    onFrame(bytes);
  }

  function drawVideo() {
    const { element, look } = video;
    const { place, backdrop } = look();
    if (element.readyState < 2) return; // there is no picture yet
    const { x, y, width, height } = boxOf(place, { width: element.videoWidth, height: element.videoHeight });
    if (!backdrop) return context.drawImage(element, x, y, width, height);
    const { canvas: cut } = cutting;
    [cut.width, cut.height] = [Math.ceil(width), Math.ceil(height)]; // which also empties it
    cutting.drawImage(element, 0, 0, cut.width, cut.height);
    const picture = cutting.getImageData(0, 0, cut.width, cut.height);
    cutOut(picture.data, backdrop);
    cutting.putImageData(picture, 0, 0);
    context.drawImage(cut, x, y, width, height);
  }

  // A timer, because a window that is minimized gets no animation frames.
  function run() {
    const needed = on || Boolean(video);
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

    // `look` is asked before every frame for the place of the video, and for the color of the background to remove, if any.
    show(element, look) {
      video = { element, look };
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

if (typeof module !== 'undefined') module.exports = { createCamera };
