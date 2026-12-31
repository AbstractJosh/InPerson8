const test = require('node:test');
const assert = require('node:assert/strict');
const { pickDevices } = require('../ui/devices');

const device = (kind, deviceId, label) => ({ kind, deviceId, label });
const speakers = device('audiooutput', 's', 'Speakers (3- USB Audio CODEC ) (08bb:2902)');
const mic = device('audioinput', 'm', 'Microphone (3- USB Audio CODEC ) (08bb:2902)');
const cableIn = device('audiooutput', 'ci', 'CABLE Input (VB-Audio Virtual Cable)');
const cableOut = device('audioinput', 'co', 'CABLE Output (VB-Audio Virtual Cable)');
const steamIn = device('audiooutput', 'si', 'Speakers (Steam Streaming Microphone)');
const steamOut = device('audioinput', 'so', 'Microphone (Steam Streaming Microphone)');

test('the first run finds the real mic and the virtual one', () => {
  const picked = pickDevices([device('audioinput', 'default', 'Default - Microphone'), cableOut, mic, speakers, cableIn], {});
  assert.equal(picked.mic, mic);
  assert.equal(picked.cable, cableIn);
  assert.equal(picked.listenOn, cableOut);
  assert.equal(picked.ears, null); // the Windows default
});

test('a virtual mic is never offered as your own mic, because it would feed itself', () => {
  const picked = pickDevices([cableOut, cableIn, steamOut, steamIn], { mic: { id: 'co', label: cableOut.label } });
  assert.deepEqual(picked.mics, []);
  assert.equal(picked.mic, null);
});

test('VB-CABLE wins over the Steam one, unless the user chose', () => {
  assert.equal(pickDevices([steamIn, cableIn], {}).cable, cableIn);
  assert.equal(pickDevices([steamIn, cableIn], { cable: { id: 'si', label: steamIn.label } }).cable, steamIn);
});

test('a virtual mic that is off in Windows shows as having nothing to listen on', () => {
  const picked = pickDevices([steamIn, mic], {});
  assert.equal(picked.cable, steamIn);
  assert.equal(picked.listenOn, null);
});

test('a device in another USB port is still the same device', () => {
  const saved = { mic: { id: 'old', label: 'Microphone (2- USB Audio CODEC ) (08bb:2902)' }, ears: { id: 'old', label: 'Speakers (USB Audio CODEC )' } };
  const other = device('audioinput', 'x', 'Microphone (Realtek(R) Audio)');
  const picked = pickDevices([other, mic, speakers], saved);
  assert.equal(picked.mic, mic);
  assert.equal(picked.ears, speakers);
});

test('the user can choose to use no mic', () => {
  assert.equal(pickDevices([mic], { mic: { id: '', label: '' } }).mic, null);
});

test('the webcam and the camera of OBS are told apart', () => {
  const webcam = device('videoinput', 'w', 'USB Camera (0c45:6366)');
  const other = device('videoinput', 'o', 'HD Webcam (046d:082d)');
  const obs = device('videoinput', 'v', 'OBS Virtual Camera');
  const picked = pickDevices([obs, webcam, other, mic], {});
  assert.deepEqual(picked.cameras, [webcam, other]);
  assert.equal(picked.camera, webcam);
  assert.equal(picked.obs, obs);
  assert.equal(pickDevices([webcam, other], { camera: { id: 'gone', label: other.label } }).camera, other);
  assert.equal(pickDevices([webcam], { camera: { id: '', label: '' } }).camera, null); // the user wants none
  assert.equal(pickDevices([other], { camera: { id: 'gone', label: webcam.label } }).camera, null); // another one could show what the user does not want to show
  assert.equal(pickDevices([webcam], {}).obs, null);
});
