const { app, BrowserWindow, Menu, ipcMain, screen } = require('electron');
const fs = require('fs');
const path = require('path');

let win;
let scale = 0.5;
let alwaysOnTop = true;
let settingsPath;
let savedPosition;
let savePositionTimer;

const BASE_WIDTH = 420;
const BASE_HEIGHT = 410;
const WINDOW_PAD = 52;

function debugLog(event, detail = '') {
  if (process.env.MUZHIPET_DEBUG === '1') {
    console.log(`[muzhipet] ${event}${detail ? ` ${detail}` : ''}`);
  }
}

function loadSettings() {
  settingsPath = path.join(app.getPath('userData'), 'settings.json');

  try {
    const stored = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    if (Number.isFinite(stored.scale)) scale = clamp(stored.scale, 0.3, 2.2);
    if (typeof stored.alwaysOnTop === 'boolean') alwaysOnTop = stored.alwaysOnTop;
    if (Number.isFinite(stored.position?.x) && Number.isFinite(stored.position?.y)) {
      savedPosition = { x: Math.round(stored.position.x), y: Math.round(stored.position.y) };
    }
  } catch (error) {
    if (error.code !== 'ENOENT') debugLog('settings-load-failed', error.message);
  }
}

function saveSettings() {
  if (!settingsPath) return;

  try {
    fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
    const temporaryPath = `${settingsPath}.tmp`;
    fs.writeFileSync(temporaryPath, JSON.stringify({
      scale,
      alwaysOnTop,
      position: savedPosition,
    }, null, 2));
    fs.renameSync(temporaryPath, settingsPath);
  } catch (error) {
    debugLog('settings-save-failed', error.message);
  }
}

function windowSizeFor(nextScale = scale) {
  return {
    width: Math.round(BASE_WIDTH * nextScale + Math.max(WINDOW_PAD, 56 * nextScale) * 2),
    height: Math.round(BASE_HEIGHT * nextScale + WINDOW_PAD * 2),
  };
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function keepOnScreen(bounds) {
  const display = screen.getDisplayMatching(bounds).workArea;
  return {
    x: bounds.width > display.width ? display.x + Math.round((display.width - bounds.width) / 2)
      : clamp(bounds.x, display.x, display.x + display.width - bounds.width),
    y: bounds.height > display.height ? display.y + display.height - bounds.height
      : clamp(bounds.y, display.y, display.y + display.height - bounds.height),
    width: bounds.width,
    height: bounds.height,
  };
}

function rememberPosition() {
  if (!win || win.isDestroyed()) return;
  const { x, y } = win.getBounds();
  savedPosition = { x, y };
  clearTimeout(savePositionTimer);
  savePositionTimer = setTimeout(saveSettings, 300);
}

function restoreOnScreen() {
  if (!win || win.isDestroyed()) return;
  const bounds = keepOnScreen(win.getBounds());
  win.setBounds(bounds);
  rememberPosition();
}

function applyScale(nextScale) {
  scale = clamp(nextScale, 0.3, 2.2);
  if (!win || win.isDestroyed()) {
    saveSettings();
    rebuildDockMenu();
    return;
  }

  const bounds = win.getBounds();
  const nextSize = windowSizeFor(scale);
  const nextBounds = keepOnScreen({
    x: bounds.x,
    y: bounds.y + bounds.height - nextSize.height,
    ...nextSize,
  });

  win.setBounds(nextBounds, true);
  rememberPosition();
  win.webContents.send('pet:scale', scale);
  saveSettings();
  rebuildDockMenu();
}

function applyAlwaysOnTop(nextValue) {
  alwaysOnTop = Boolean(nextValue);
  if (win && !win.isDestroyed()) {
    win.setAlwaysOnTop(alwaysOnTop, alwaysOnTop ? 'floating' : 'normal');
  }
  saveSettings();
  rebuildDockMenu();
}

function sizeMenuTemplate() {
  return [
    ['迷你（30%）', 0.3],
    ['50%', 0.5],
    ['小（75%）', 0.75],
    ['正常（100%）', 1],
    ['大（135%）', 1.35],
    ['超大（180%）', 1.8],
    ['最大（220%）', 2.2],
  ].map(([label, value]) => ({
    label,
    type: 'radio',
    checked: Math.abs(scale - value) < 0.03,
    click: () => applyScale(value),
  }));
}

function showPetWindow() {
  if (!win || win.isDestroyed()) {
    createWindow();
    return;
  }
  win.show();
  win.moveTop();
  win.focus();
}

function petMenu() {
  return [
    { label: '宠物大小', submenu: sizeMenuTemplate() },
    {
      label: '始终置顶',
      type: 'checkbox',
      checked: alwaysOnTop,
      click: (item) => applyAlwaysOnTop(item.checked),
    },
    { label: '隐藏桌宠', enabled: Boolean(win?.isVisible()), click: () => win?.hide() },
    { type: 'separator' },
    { label: '退出程序', role: 'quit' },
  ];
}

function rebuildDockMenu() {
  if (process.platform !== 'darwin' || !app.isReady() || !app.dock) return;
  app.dock.setMenu(Menu.buildFromTemplate([
    { label: '打开/显示桌宠', click: showPetWindow },
    ...petMenu(),
  ]));
}

function showContextMenu() {
  if (win) Menu.buildFromTemplate(petMenu()).popup({ window: win });
}

function setMousePassthrough(shouldPassThrough) {
  if (!win || win.isDestroyed()) return;

  const passthrough = Boolean(shouldPassThrough);
  win.setIgnoreMouseEvents(passthrough, passthrough ? { forward: true } : undefined);
}

function createWindow() {
  const size = windowSizeFor();
  const workArea = screen.getPrimaryDisplay().workArea;

  const initialBounds = keepOnScreen({
    ...size,
    x: savedPosition?.x ?? workArea.x + workArea.width - size.width - 80,
    y: savedPosition?.y ?? workArea.y + workArea.height - size.height - 80,
  });

  win = new BrowserWindow({
    ...initialBounds,
    frame: false,
    transparent: true,
    resizable: false,
    hasShadow: false,
    alwaysOnTop,
    skipTaskbar: false,
    fullscreenable: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.setAlwaysOnTop(alwaysOnTop, 'floating');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  setMousePassthrough(true);
  win.loadFile(path.join(__dirname, 'index.html'));
  win.on('show', rebuildDockMenu);
  win.on('hide', rebuildDockMenu);
  win.on('move', rememberPosition);
  win.on('closed', () => {
    clearTimeout(savePositionTimer);
    saveSettings();
    win = null;
    rebuildDockMenu();
  });
}

app.whenReady().then(() => {
  loadSettings();
  if (process.platform === 'darwin' && app.dock) app.dock.show();
  createWindow();
  screen.on('display-removed', restoreOnScreen);
  screen.on('display-metrics-changed', restoreOnScreen);
  rebuildDockMenu();
});

app.on('activate', showPetWindow);

app.on('window-all-closed', () => {
  if (process.platform === 'darwin') return;
  app.quit();
});

ipcMain.handle('pet:get-state', () => ({
  scale,
  hasSmileVideo: fs.existsSync(path.join(__dirname, '../assets/states/smile.webm')),
}));

ipcMain.on('pet:move-by', (_event, delta) => {
  if (!win || !delta) return;
  const bounds = win.getBounds();
  const nextBounds = keepOnScreen({
    x: Math.round(bounds.x + delta.x),
    y: Math.round(bounds.y + delta.y),
    width: bounds.width,
    height: bounds.height,
  });
  win.setPosition(nextBounds.x, nextBounds.y, false);
});

ipcMain.on('pet:set-scale', (_event, nextScale) => {
  applyScale(Number(nextScale) || scale);
});

ipcMain.on('pet:show-menu', showContextMenu);

ipcMain.on('pet:set-mouse-passthrough', (event, value) => {
  if (!win || event.sender !== win.webContents) return;
  setMousePassthrough(value);
});
