// Hands pictures to the OBS camera, which is a camera to other apps. OBS itself stays closed: its camera reads the pictures from memory
// with a certain name, and whoever makes that memory has the camera. This is how OBS works inside (shared-memory-queue.c in its win-dshow
// plugin), not a promise, so an update of OBS can break it.
const HEADER = 80; // bytes
const BEFORE = 32; // bytes in front of every frame, for its time
const [STARTING, READY, STOPPING] = [1, 2, 3];
const [WRITTEN, READABLE, STATE] = [0, 4, 8]; // where the number of the last frame is, twice, and one of the states

const rounded = (bytes) => Math.ceil(bytes / 32) * 32;
const bytesIn = (width, height) => width * height * 1.5; // NV12: brightness for every pixel, color for every four

// The header, and where each of the three slots for frames begins.
function layout(width, height, fps) {
  const slot = rounded(BEFORE + bytesIn(width, height));
  const at = [0, 1, 2].map((n) => rounded(HEADER) + n * slot);
  const header = Buffer.alloc(HEADER);
  header.writeUInt32LE(STARTING, STATE);
  at.forEach((byte, n) => header.writeUInt32LE(byte, 12 + n * 4));
  header.writeUInt32LE(width, 28);
  header.writeUInt32LE(height, 32);
  header.writeBigUInt64LE(BigInt(Math.round(1e7 / fps)), 40);
  return { header, at, size: at[2] + slot };
}

let kernel;
function loadKernel() {
  const library = require('koffi').load('kernel32.dll'); // here, so that the app starts without it
  const func = (declaration) => library.func(declaration);
  // Places in memory are plain numbers, which can be added to.
  return {
    open: func('intptr_t __stdcall OpenFileMappingW(uint32_t access, int inherit, str16 name)'),
    create: func('intptr_t __stdcall CreateFileMappingW(intptr_t file, void *security, uint32_t protect, uint32_t sizeHigh, uint32_t sizeLow, str16 name)'),
    map: func('intptr_t __stdcall MapViewOfFile(intptr_t mapping, uint32_t access, uint32_t offsetHigh, uint32_t offsetLow, size_t size)'),
    unmap: func('int __stdcall UnmapViewOfFile(intptr_t view)'),
    close: func('int __stdcall CloseHandle(intptr_t handle)'),
    copy: func('void __stdcall RtlMoveMemory(intptr_t to, const uint8_t *from, size_t size)'),
  };
}

function createObsCamera({ name = 'OBSVirtualCamVideo', width = 1280, height = 720, fps = 30 } = {}) {
  const { header, at, size } = layout(width, height, fps);
  let memory = null; // { mapping, view } while it is on
  let count = 0;

  const write = (byte, bytes) => kernel.copy(memory.view + byte, bytes, bytes.length);
  const writeNumber = (byte, value) => write(byte, Buffer.from(Uint32Array.of(value).buffer));

  return {
    start() {
      if (memory) return;
      kernel ??= loadKernel();
      const taken = kernel.open(4, 0, name); // 4 is to read
      if (taken) {
        kernel.close(taken);
        throw new Error('OBS is using its virtual camera. Stop it in OBS and try again');
      }
      const mapping = kernel.create(-1, null, 4, 0, size, name); // not a file on disk, to read and write
      const view = mapping ? Number(kernel.map(mapping, 6, 0, 0, size)) : 0; // 6 is to read and write
      if (!view) {
        if (mapping) kernel.close(mapping);
        throw new Error('Windows did not open the virtual camera');
      }
      memory = { mapping, view };
      count = 0;
      write(0, header);
    },

    // One picture, as NV12.
    frame(bytes) {
      if (!memory || !(bytes instanceof Uint8Array) || bytes.length !== bytesIn(width, height)) return;
      const slot = at[++count % 3];
      writeNumber(WRITTEN, count);
      write(slot, Buffer.from(BigUint64Array.of(process.hrtime.bigint()).buffer));
      write(slot + BEFORE, bytes);
      writeNumber(READABLE, count);
      writeNumber(STATE, READY);
    },

    // Apps that watch the camera get the picture that OBS shows when it is off.
    stop() {
      if (!memory) return;
      writeNumber(STATE, STOPPING);
      kernel.unmap(memory.view);
      kernel.close(memory.mapping);
      memory = null;
    },

    on: () => memory !== null,
  };
}

module.exports = { createObsCamera, layout };
