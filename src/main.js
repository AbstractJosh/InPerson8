const path = require('node:path');
const { app, BrowserWindow, dialog, globalShortcut, ipcMain, nativeTheme, screen, session, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const { createLibrary } = require('./library');
const { createUpdates } = require('./updates');

const UI = path.join(__dirname, '..', 'ui');
// The only things outside the app that its windows may open.
const PAGES = { cable: 'https://vb-audio.com/Cable/', recording: 'ms-settings:sound-devices' };

if (!app.requestSingleInstanceLock()) app.exit();

let library;
let board = null;
const editors = new Map(); // sound id -> its editor window
let deadKeys = []; // shortcuts that another app has taken
let typing = false; // the board shows something that needs the keyboard
let busy = false; // the board records, or passes on the user's voice
let leaving = false; // the board closes once the editors have

function createWindow(options) {
  return new BrowserWindow({
    show: false,
    backgroundColor: '#0b0b0c',
    title: 'InPerson8',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    autoHideMenuBar: true,
    ...options,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, ...options.webPreferences },
  });
}

const tell = (name, value) => BrowserWindow.getAllWindows().forEach((win) => win.webContents.send(`event:${name}`, value));
// An update restarts the app, so it must not cut off the user's voice or lose an edit.
const updates = createUpdates({ updater: autoUpdater, busy: () => busy || editors.size > 0, onChange: () => tell('update', updates.state()) });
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
  board = createWindow({
    width: 520, height: 600, ...(onScreen ? bounds : {}),
    minWidth: 340, minHeight: 240,
    frame: false,
    // It has to keep playing, and passing on the voice, behind other windows. A shortcut must be able to start it.
    webPreferences: { backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
  });
  const remember = () => library.set({ bounds: board.getBounds() });
  board.on('moved', remember);
  board.on('resized', remember);
  // The editors go first: they ask about edits that are not saved.
  board.on('close', (event) => {
    if (!editors.size) return;
    event.preventDefault();
    leaving = true;
    for (const win of editors.values()) win.close();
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

function openEditor(id) {
  if (editors.has(id)) return editors.get(id).focus();
  // On the board's monitor, as large as fits there.
  const { workArea: area } = screen.getDisplayMatching(board.getBounds());
  const [width, height] = [Math.min(1000, area.width), Math.min(480, area.height)];
  const win = createWindow({
    width, height, x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + (area.height - height) / 2), minWidth: 720, minHeight: 360,
    parent: board, // keeps it above the board, which may be on top of everything
    minimizable: false,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0b0b0c', symbolColor: '#a8a7a3', height: 40 },
  });
  editors.set(id, win);
  win.on('closed', () => {
    editors.delete(id);
    if (leaving && !editors.size) board.close();
  });
  win.webContents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(win, { type: 'warning', title: 'InPerson8', message: 'Close without saving your edit?', buttons: ['Close without saving', 'Keep editing'], defaultId: 1, cancelId: 1, noLink: true });
    if (choice === 0) event.preventDefault(); // which here means: close it
    else leaving = false;
  });
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(UI, 'editor.html'), { query: { id } });
}

// ---- Shortcuts ----

function registerShortcuts() {
  globalShortcut.unregisterAll();
  const { sounds, stopKeys } = library.get();
  const wanted = [...sounds.map(({ id, keys }) => [keys, 'press', id]), [stopKeys, 'stop']].filter(([keys]) => keys);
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
handle('store', (bytes, type) => library.store(bytes, type));
handle('read', (file) => library.read(file));
// While the user presses new keys, the old ones must reach the window instead of playing something.
handle('recording-keys', (on) => (on ? globalShortcut.unregisterAll() : registerShortcuts()));
handle('update', () => { updates.install(); });
handleChange('set', (patch) => {
  library.set(patch);
  if ('pinned' in patch) pin();
  if (patch.askUpdates) updates.check();
});
handleChange('save-sound', (sound, at) => library.saveSound(sound, at));
handleChange('remove-sound', (id) => {
  library.removeSound(id);
  editors.get(id)?.destroy();
});

ipcMain.on('edit', (event, id) => { if (library.get().sounds.some((sound) => sound.id === id)) openEditor(id); });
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
  registerShortcuts();
  openBoard();
  if (library.get().askUpdates) updates.check();
});

app.on('second-instance', () => {
  board?.restore();
  board?.show();
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
