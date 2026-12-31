// Plays sounds to two places at once: the user's own speakers, and the virtual mic that other people hear.
// The user's voice goes to the virtual mic only.
const loudness = (volume) => volume ** 2; // ears hear steps in volume this way
const NEW_VOLUME = 0.3; // of a new sound, and where a double-click puts its knob

// The voice as it is: what Windows and Chromium do to clean it up would remove sounds, too.
const openMic = (deviceId) => navigator.mediaDevices.getUserMedia({
  audio: { deviceId: { exact: deviceId }, channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
});

function createMixer({ onChange }) {
  const createOutput = () => {
    const context = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
    const master = new GainNode(context);
    master.connect(context.destination);
    return { context, master, sink: null };
  };
  const ears = createOutput();
  const mic = createOutput();
  const playing = new Map(); // sound id -> what plays it
  let voice = null; // { deviceId, stream }
  let settling = Promise.resolve();

  async function setSink(output, sink) {
    if (output.sink === sink) return;
    output.sink = null;
    await output.context.setSinkId(sink ?? { type: 'none' });
    output.sink = sink;
  }

  async function setVoice(deviceId) {
    if ((voice?.deviceId ?? null) === deviceId && voice?.stream.active !== false) return;
    voice?.stream.getTracks().forEach((track) => track.stop());
    voice = null;
    if (!deviceId) return;
    const stream = await openMic(deviceId);
    mic.context.createMediaStreamSource(stream).connect(mic.context.destination);
    voice = { deviceId, stream };
  }

  function stop(id) {
    const sound = playing.get(id);
    if (!sound) return;
    playing.delete(id);
    sound.parts.forEach(({ source }) => source.stop());
    onChange(id);
  }

  return {
    // One change at a time: Windows can report several in a row when something is plugged in.
    setDevices(devices) {
      settling = settling.catch(() => {}).then(async () => {
        await setSink(ears, devices.ears?.deviceId ?? '');
        await setSink(mic, devices.cable?.deviceId ?? null);
        await setVoice((devices.cable && devices.mic?.deviceId) ?? null); // without a virtual mic there is no reason to listen
      });
      return settling;
    },

    setMaster(volume) {
      for (const { context, master } of [ears, mic]) master.gain.setTargetAtTime(loudness(volume), context.currentTime, 0.01);
    },

    // With `loop` it goes on until it is stopped.
    play(id, buffer, volume, loop = false) {
      stop(id);
      const parts = [ears, mic].map(({ context, master }) => {
        context.resume();
        const source = new AudioBufferSourceNode(context, { buffer, loop });
        const gain = new GainNode(context, { gain: loudness(volume) });
        source.connect(gain).connect(master);
        source.start();
        return { source, gain };
      });
      const sound = { parts, loop, from: ears.context.currentTime, length: buffer.duration };
      playing.set(id, sound);
      parts[0].source.onended = () => { if (playing.get(id) === sound) stop(id); };
      onChange(id);
    },

    stop,
    stopAll: () => [...playing.keys()].forEach(stop),
    setVolume: (id, volume) => playing.get(id)?.parts.forEach(({ gain }) => { gain.gain.value = loudness(volume); }),

    // Without the loop, what plays goes on to its end.
    setLoop(id, loop) {
      const sound = playing.get(id);
      if (!sound) return;
      sound.from = ears.context.currentTime - this.progress(id) * sound.length; // only this round counts from now on
      sound.loop = loop;
      for (const { source } of sound.parts) source.loop = loop;
    },

    // How far along a sound is, from 0 to 1, or null when it is not playing.
    progress(id) {
      const sound = playing.get(id);
      if (!sound) return null;
      const rounds = (ears.context.currentTime - sound.from) / sound.length;
      return sound.loop ? rounds % 1 : Math.min(1, rounds);
    },
  };
}
