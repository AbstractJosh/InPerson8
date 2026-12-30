const { contextBridge, ipcRenderer } = require('electron');

const ACTIONS = ['state', 'set', 'save-sound', 'remove-sound', 'store', 'read', 'recording-keys', 'update', 'youtube-ready', 'youtube-tools', 'youtube-search', 'youtube-listen', 'youtube-part'];
const SIGNALS = ['keyboard', 'busy', 'minimize', 'close', 'open'];

contextBridge.exposeInMainWorld('app', {
  // Resolves with the answer, or fails with a message for the user.
  async run(action, ...args) {
    if (!ACTIONS.includes(action)) throw new Error('Unknown action');
    const { problem, value } = await ipcRenderer.invoke(action, ...args);
    if (problem) throw new Error(problem);
    return value;
  },
  send: (signal, ...args) => { if (SIGNALS.includes(signal)) ipcRenderer.send(signal, ...args); },
  on: (name, handler) => { ipcRenderer.on(`event:${name}`, (event, ...args) => handler(...args)); },
});
