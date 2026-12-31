const path = require('node:path');
const { app, BrowserWindow, globalShortcut, ipcMain, nativeTheme, protocol, screen, session, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const { createObsCamera } = require('./camera');
const { createLibrary } = require('./library');
const { serve } = require('./serve');
const { createUpdates } = require('./updates');
const { createYoutube, pieceOf } = require('./youtube');

const UI = path.join(__dirname, '..', 'ui');
// The only things outside the app that its windows may open.
const PAGES = { cable: 'https://vb-audio.com/Cable/', obs: 'https://obsproject.com/', recording: 'ms-settings:sound-devices' };

if (!app.requestSingleInstanceLock()) app.exit();

// Where the window gets the pictures of videos: library://files/ and the name of the file.
protocol.registerSchemesAsPrivileged([{ scheme: 'library', privileges: { standard: true, stream: true, corsEnabled: true } }]);

let library;
let board = null;
let deadKeys = []; // shortcuts that another app has taken
let typing = false; // the board shows something that needs the keyboard
let busy = false; // the board records, edits, or passes on the user's voice

const tell = (name, value) => BrowserWindow.getAllWindows().forEach((win) => win.webContents.send(`event:${name}`, value));
// An update restarts the app, so it must not cut off the user's voice or lose an edit.
const updates = createUpdates({ updater: autoUpdater, busy: () => busy, onChange: () => tell('update', updates.state()) });
const youtube = createYoutube({ dir: path.join(app.getPath('userData'), 'tools') });
const camera = createObsCamera();
const state = () => ({ ...library.get(), deadKeys, update: updates.state() });
const broadcast = () => tell('state', state());

// ---- The board ----

// Electron puts windows on the usual level right behind the taskbar. Windows takes the taskbar down for
// full-screen apps, and the board would go down with it. From this level up it stays.
const LEVEL = 'screen-saver';

// While it floats on top, using it must not take the keyboard away from the game or the call.
function pin() {
  const { pinned } = library.get();
  board.setAlwaysOnTop(pinned, LEVEL);
  board.setFocusable(!pinned || typing);
  board.setSkipTaskbar(false); // a window that cannot have the keyboard would leave the taskbar
  if (typing) board.focus();
}

function openBoard() {
  const { bounds } = library.get();
  const onScreen = bounds && screen.getAllDisplays().some(({ workArea: area }) => (
    bounds.x + bounds.width > area.x + 40 && bounds.x < area.x + area.width - 40 && bounds.y >= area.y && bounds.y < area.y + area.height - 40
  ));
  board = new BrowserWindow({
    width: 800, height: 600, ...(onScreen ? bounds : {}),
    minWidth: 640, minHeight: 420, // room for five panels in a row, and for the timeline
    show: false,
    frame: false,
    backgroundColor: '#0b0b0c',
    title: 'InPerson8',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true,
      // It has to keep playing, and passing on the voice, behind other windows. A shortcut must be able to start it.
      backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required',
    },
  });
  const remember = () => library.set({ bounds: board.getBounds() });
  board.on('moved', remember);
  board.on('resized', remember);
  // An edit is not saved, and the board asks about it. That must be seen.
  board.webContents.on('will-prevent-unload', () => {
    if (board.isMinimized()) board.restore();
    board.show();
  });
  board.on('closed', () => {
    clearInterval(watch);
    app.quit();
  });
  board.once('ready-to-show', () => {
    pin();
    board.show();
  });
  board.loadFile(path.join(UI, 'board.html'));
  // Other programs, such as games, can take its place on top away.
  const watch = setInterval(() => { if (library.get().pinned && !board.isAlwaysOnTop()) board.setAlwaysOnTop(true, LEVEL); }, 1000);
}

// ---- Shortcuts ----

function registerShortcuts() {
  globalShortcut.unregisterAll();
  const { sounds, videos, stopKeys } = library.get();
  const wanted = [...[...sounds, ...videos].map(({ id, keys }) => [keys, 'press', id]), [stopKeys, 'stop']].filter(([keys]) => keys);
  deadKeys = wanted.filter(([keys, ...event]) => !globalShortcut.register(keys, () => board?.webContents.send(`event:${event[0]}`, event[1]))).map(([keys]) => keys);
}

// ---- What the windows may ask ----

function handle(name, work) {
  ipcMain.handle(name, async (event, ...args) => {
    try {
      return { value: await work(...args) };
    } catch (error) {
      return { problem: error.message };
    }
  });
}

// Something about the sounds or settings changed: every window hears about it.
function handleChange(name, work) {
  handle(name, (...args) => {
    work(...args);
    registerShortcuts();
    broadcast();
  });
}

handle('state', state);
handle('store', (bytes, type, ofVideo) => library.store(bytes, type, ofVideo));
handle('read', (file) => library.read(file));
handle('copy', (from, type) => library.copy(from, type));
// While the user presses new keys, the old ones must reach the window instead of playing something.
handle('recording-keys', (on) => (on ? globalShortcut.unregisterAll() : registerShortcuts()));
handle('update', () => { updates.install(); });
handle('camera-on', () => camera.start());
handle('camera-off', () => camera.stop());
handle('youtube-ready', () => youtube.ready());
handle('youtube-tools', () => youtube.getTools((percent) => tell('youtube-tools', percent)));
handle('youtube-search', (text) => youtube.search(text));
handle('youtube-listen', (id, attempt) => youtube.listen(id, attempt));
handle('youtube-part', async (id, pin, withPicture) => {
  const { picture, ...part } = await youtube.part(id, pin, withPicture);
  return picture ? { ...part, picture: library.store(picture, 'mp4', true) } : part; // too large to pass through the window
});
handleChange('set', (patch) => {
  library.set(patch);
  if ('pinned' in patch) pin();
  if (patch.askUpdates) updates.check();
});
handleChange('save-sound', (sound, at) => library.saveSound(sound, at));
handleChange('remove-sound', (id) => library.removeSound(id));

ipcMain.on('camera-frame', (event, bytes) => camera.frame(bytes));
ipcMain.on('keyboard', (event, wanted) => {
  typing = Boolean(wanted);
  pin();
});
ipcMain.on('busy', (event, on) => { busy = Boolean(on); });
ipcMain.on('minimize', () => board.minimize());
ipcMain.on('close', () => board.close());
ipcMain.on('open', (event, name) => { if (Object.hasOwn(PAGES, name)) shell.openExternal(PAGES[name]); });

// ---- App ----

app.on('web-contents-created', (event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (navigation) => navigation.preventDefault());
});

app.whenReady().then(() => {
  nativeTheme.themeSource = 'dark';
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback) => callback(['media', 'speaker-selection'].includes(permission)));
  library = createLibrary({ dir: app.getPath('userData') });
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['https://*.googlevideo.com/*'] }, ({ requestHeaders: { Range, ...others } }, send) => {
    send({ requestHeaders: Range ? { ...others, Range: pieceOf(Range) } : others });
  });
  protocol.handle('library', ({ url, headers }) => {
    try {
      return serve(library.pathOf(new URL(url).pathname.slice(1)), headers.get('range'));
    } catch {
      return new Response(null, { status: 404 });
    }
  });
  registerShortcuts();
  openBoard();
  if (library.get().askUpdates) updates.check();
});

app.on('second-instance', () => {
  board?.restore();
  board?.show();
});
app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  youtube.stop();
  camera.stop();
});
app.on('window-all-closed', () => app.quit());
