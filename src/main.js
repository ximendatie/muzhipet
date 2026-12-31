const { app, BrowserWindow, Menu, ipcMain, screen, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');

let win;
let scale = 0.5;
let alwaysOnTop = true;
let clickThrough = false;
const responses = { alternate: '轮流回应', smile: '起身笑一笑', look: '趴着抬头' };
const motion = { response: 'alternate', breathe: true };
let passBackground = true;
let stepAsideTimer;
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
    if (typeof stored.clickThrough === 'boolean') clickThrough = stored.clickThrough;
    if (typeof stored.response === 'string' && Object.hasOwn(responses, stored.response)) {
      motion.response = stored.response;
    }
    if (typeof stored.breathe === 'boolean') motion.breathe = stored.breathe;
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
      clickThrough,
      ...motion,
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

function keepOnScreen(bounds, display = screen.getDisplayMatching(bounds).workArea) {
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

function moveToCorner(displayId, right) {
  // A monitor can disappear while a native menu is still open.
  const display = displayId == null && win && !win.isDestroyed()
    ? screen.getDisplayMatching(win.getBounds())
    : screen.getAllDisplays().find(d => d.id === displayId) ?? screen.getPrimaryDisplay();
  const area = display.workArea;
  const size = windowSizeFor();
  const bounds = keepOnScreen({
    ...size,
    x: area.x + (right ? area.width - size.width : 0),
    y: area.y + area.height - size.height,
  }, area);
  if (!win || win.isDestroyed()) {
    savedPosition = { x: bounds.x, y: bounds.y };
    createWindow();
  } else {
    win.setBounds(bounds);
    if (!win.isVisible()) win.showInactive();
  }
  rememberPosition();
}

function positionMenuTemplate() {
  const primary = screen.getPrimaryDisplay();
  const displays = screen.getAllDisplays();
  return [
    { label: '当前屏幕左下角', click: () => moveToCorner(null, false) },
    { label: '当前屏幕右下角', click: () => moveToCorner(null, true) },
    ...(displays.length > 1 ? [
      { type: 'separator' },
      ...displays.map(({ id, label }, i) => ({
        label: `移到屏幕 ${i + 1}${label ? ' · ' + label : ''}${id === primary.id ? '（主屏）' : ''}`,
        click: () => moveToCorner(id, true),
      })),
    ] : []),
  ];
}

function applyScale(nextScale) {
  const value = Math.round(clamp(nextScale, 0.3, 2.2) * 100) / 100;
  if (value === scale) return;
  scale = value;
  if (!win || win.isDestroyed()) {
    saveSettings();
    rebuildDockMenu();
    return;
  }

  const bounds = win.getBounds();
  const nextSize = windowSizeFor(scale);
  const nextBounds = keepOnScreen({
    x: bounds.x + Math.floor(bounds.width / 2) - Math.floor(nextSize.width / 2),
    y: bounds.y + bounds.height - nextSize.height,
    ...nextSize,
  }, screen.getDisplayMatching(bounds).workArea);

  win.setBounds(nextBounds);
  rememberPosition();
  win.webContents.send('pet:scale', scale);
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

function updateMotion(changes) {
  Object.assign(motion, changes);
  if (win && !win.isDestroyed()) win.webContents.send('pet:motion', motion);
  saveSettings();
  rebuildDockMenu();
}

function petMenu() {
  return [
    {
      label: '点击回应',
      submenu: Object.entries(responses).map(([response, label]) => ({
        label, type: 'radio', checked: motion.response === response,
        click: () => updateMotion({ response }),
      })),
    },
    {
      label: '睡眠微动作',
      type: 'checkbox',
      checked: motion.breathe,
      click: item => updateMotion({ breathe: item.checked }),
    },
    { type: 'separator' },
    { label: '宠物大小', submenu: sizeMenuTemplate() },
    { label: '摆放位置', submenu: positionMenuTemplate() },
    {
      label: stepAsideTimer ? '立即恢复互动' : '让开 10 秒',
      enabled: !clickThrough,
      click: stepAsideTimer ? () => setStepAside(false) : () => setStepAside(true),
    },
    {
      label: '鼠标穿透（可在程序坞关闭）',
      type: 'checkbox',
      checked: clickThrough,
      click: (item) => {
        clearTimeout(stepAsideTimer);
        stepAsideTimer = null;
        clickThrough = item.checked;
        updateMousePolicy();
        saveSettings();
        rebuildDockMenu();
      },
    },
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

function setStepAside(active) {
  if (clickThrough) return;
  clearTimeout(stepAsideTimer);
  stepAsideTimer = active ? setTimeout(() => setStepAside(false), 10000) : null;
  updateMousePolicy();
  rebuildDockMenu();
}

function updateMousePolicy() {
  if (!win || win.isDestroyed()) return;

  // Keep receiving pointer moves so leaving the silhouette restores opacity.
  const passthrough = passBackground || clickThrough || Boolean(stepAsideTimer);
  win.setIgnoreMouseEvents(passthrough, passthrough ? { forward: true } : undefined);
  win.setOpacity(stepAsideTimer || (clickThrough && !passBackground) ? 0.18 : 1);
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
  passBackground = true;
  updateMousePolicy();
  win.loadFile(path.join(__dirname, 'index.html'));
  win.on('show', rebuildDockMenu);
  win.on('hide', rebuildDockMenu);
  win.on('move', rememberPosition);
  win.on('closed', () => {
    clearTimeout(stepAsideTimer);
    stepAsideTimer = null;
    clearTimeout(savePositionTimer);
    saveSettings();
    win = null;
    rebuildDockMenu();
  });
}

app.whenReady().then(() => {
  loadSettings();
  if (process.platform === 'darwin' && app.dock) {
    // macOS 26 can put a second white tile behind the bundled ICNS.
    const icon = nativeImage.createFromPath(path.join(__dirname, '../build/icon.iconset/icon_256x256.png'));
    if (!icon.isEmpty()) app.dock.setIcon(icon);
    app.dock.show();
  }
  createWindow();
  screen.on('display-added', rebuildDockMenu);
  for (const event of ['display-removed', 'display-metrics-changed']) {
    screen.on(event, () => {
      restoreOnScreen();
      rebuildDockMenu();
    });
  }
  rebuildDockMenu();
});

app.on('activate', showPetWindow);

app.on('window-all-closed', () => {
  if (process.platform === 'darwin') return;
  app.quit();
});

ipcMain.handle('pet:get-state', () => ({
  scale,
  motion,
}));

ipcMain.on('pet:drag', (event, point, offset) => {
  if (!win || event.sender !== win.webContents || clickThrough || stepAsideTimer) return;
  if (![point?.x, point?.y, offset?.x, offset?.y].every(Number.isFinite)) return;
  const bounds = win.getBounds();
  const target = screen.getDisplayNearestPoint({ x: Math.round(point.x), y: Math.round(point.y) });
  const nextBounds = keepOnScreen({
    x: Math.round(point.x - offset.x),
    y: Math.round(point.y - offset.y),
    width: bounds.width,
    height: bounds.height,
  }, target.workArea);
  win.setPosition(nextBounds.x, nextBounds.y, false);
});

ipcMain.on('pet:zoom', (event, direction) => {
  if (!win || event.sender !== win.webContents || clickThrough || stepAsideTimer) return;
  if (direction === 1 || direction === -1) applyScale(scale + direction * 0.08);
});

ipcMain.on('pet:show-menu', showContextMenu);

ipcMain.on('pet:set-mouse-passthrough', (event, value) => {
  if (!win || event.sender !== win.webContents) return;
  passBackground = Boolean(value);
  updateMousePolicy();
});
