// Records the user's microphone.
const LONGEST_TAKE = 30; // seconds

// Starts at once. `done` brings the recording when it is stopped or as long as allowed, or null if it was cancelled.
async function openTake(deviceId) {
  const stream = await openMic(deviceId);
  const context = new AudioContext();
  const meter = new AnalyserNode(context, { fftSize: 2048 });
  context.createMediaStreamSource(stream).connect(meter);
  const samples = new Float32Array(meter.fftSize);

  const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 192000 });
  const parts = [];
  let wanted = true;
  recorder.ondataavailable = ({ data }) => parts.push(data);
  const done = new Promise((resolve) => {
    recorder.onstop = () => {
      clearTimeout(limit);
      stream.getTracks().forEach((track) => track.stop());
      context.close();
      resolve(wanted ? new Blob(parts) : null);
    };
  });
  const stop = (keep = true) => {
    wanted = keep;
    if (recorder.state !== 'inactive') recorder.stop();
  };
  recorder.start();
  const from = performance.now();
  const limit = setTimeout(stop, LONGEST_TAKE * 1000);

  return {
    done, stop,
    seconds: () => Math.min(LONGEST_TAKE, (performance.now() - from) / 1000),
    level() {
      meter.getFloatTimeDomainData(samples);
      return Math.sqrt(samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0)); // so that quiet speech shows too
    },
  };
}
