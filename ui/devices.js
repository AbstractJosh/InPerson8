// Which sound devices and webcam to use, out of what Windows has now and what the user chose before.
const VIRTUAL = /vb-audio|voicemeeter|steam streaming|virtual/i;
const BEST_CABLES = [/vb-audio virtual cable/i, /vb-audio/i, /steam streaming microphone/i];

const plain = (label) => label.replace(/ \([0-9a-f]{4}:[0-9a-f]{4}\)$/i, '').replace(/\((\d+- )/, '(').trim(); // without the USB ids and the port count
const maker = (label) => /\((.*)\)$/.exec(plain(label))?.[1]; // "CABLE Input (VB-Audio Virtual Cable)" -> "VB-Audio Virtual Cable"

function pickDevices(devices, saved) {
  const real = devices.filter(({ deviceId }) => !['', 'default', 'communications'].includes(deviceId));
  const outputs = real.filter(({ kind }) => kind === 'audiooutput');
  const inputs = real.filter(({ kind }) => kind === 'audioinput');
  const videos = real.filter(({ kind }) => kind === 'videoinput');
  const cameras = videos.filter(({ label }) => !VIRTUAL.test(label));
  // A virtual mic must not be the voice that goes into it: that would howl.
  const mics = inputs.filter(({ label }) => !VIRTUAL.test(label));
  const cables = outputs.filter(({ label }) => VIRTUAL.test(label));

  // The same device can get a new id and a new number in its name when it is plugged in elsewhere.
  const find = (list, wanted) => list.find(({ deviceId }) => deviceId === wanted?.id) ?? list.find(({ label }) => wanted?.label && plain(label) === plain(wanted.label));
  const choose = (list, wanted, first) => (wanted && !wanted.id ? null : find(list, wanted) ?? first ?? null);

  const bestCable = BEST_CABLES.map((pattern) => cables.find(({ label }) => pattern.test(label))).find(Boolean) ?? cables[0];
  const cable = choose(cables, saved.cable, bestCable);
  return {
    mics, cables, outputs, cable,
    mic: choose(mics, saved.mic, mics[0]),
    ears: choose(outputs, saved.ears),
    cameras,
    camera: choose(cameras, saved.camera, saved.camera ? null : cameras[0]), // never another one than the user chose
    obs: videos.find(({ label }) => label.startsWith('OBS Virtual Camera')) ?? null, // what other apps must use as their camera
    // What other apps must use as their mic. None if it is turned off in Windows.
    listenOn: (cable && inputs.find(({ label }) => maker(label) === maker(cable.label))) ?? null,
  };
}

if (typeof module !== 'undefined') module.exports = { pickDevices, plain };
