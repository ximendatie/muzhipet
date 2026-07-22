const { app, BrowserWindow, Menu, ipcMain, screen } = require('electron');
const fs = require('fs');
const path = require('path');

function positiveEnv(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

let win;
let scale = 0.5;
let alwaysOnTop = true;
let remindersEnabled = true;
let userDragging = false;
let petMode = 'sleeping';
let walkTimer = null;
let reminderTimer = null;
let sitTimer = null;
let settleTimer = null;
let walkTarget = null;
let walkRoute = [];
let walkVelocity = 0;
let walkPositionX = null;
let displayedWalkX = null;
let lastWalkTickAt = 0;
let turnPauseUntil = 0;
let nextReminderAt = 0;
let visualWalking = false;
let visualDirection = 1;
let visualMotionStyle = 'walk';
let motionStyle = 'walk';
let motionReadyAt = 0;
let activityIntervalMs;
let settingsPath = null;

const BASE_WIDTH = 420;
const BASE_HEIGHT = 410;
const BUBBLE_SPACE = 92;
const WINDOW_PAD = 52;
const WALK_TICK_MS = 16;
const TURN_PAUSE_MS = positiveEnv('MUZHIPET_TURN_PAUSE_MS', 180);
const MOTION_START_DELAY_MS = positiveEnv('MUZHIPET_MOTION_START_MS', 620);
const MOTION_SETTLE_MS = positiveEnv('MUZHIPET_MOTION_SETTLE_MS', 320);
const DEFAULT_ACTIVITY_INTERVAL_MS = 15 * 60 * 1000;
const SITTING_DURATION_MS = positiveEnv('MUZHIPET_SITTING_MS', 6500);
const ACTIVITY_INTERVAL_OPTIONS = [
  60 * 1000,
  5 * 60 * 1000,
  10 * 60 * 1000,
  15 * 60 * 1000,
  30 * 60 * 1000,
  60 * 60 * 1000,
];

activityIntervalMs = positiveEnv('MUZHIPET_REMINDER_MS', DEFAULT_ACTIVITY_INTERVAL_MS);

const MOTION_CONFIGS = {
  walk: {
    speed: positiveEnv('MUZHIPET_WALK_SPEED', 80),
    startSpeed: 24,
    accelerationSeconds: 0.12,
    brakeDistance: 110,
  },
  run: {
    speed: positiveEnv('MUZHIPET_RUN_SPEED', 220),
    startSpeed: 62,
    accelerationSeconds: 0.09,
    brakeDistance: 150,
  },
};

const reminderLines = [
  '起来走一走，也别忘了喝水！',
  '休息一下眼睛，喝口水，陪我散个步吧。',
  '运动时间到！先喝口水再继续。',
  '坐太久啦，喝口水，我们一起活动一下！',
];

const runReminderLines = [
  '看我冲刺！你也起来活动一下吧！',
  '起飞啦！喝口水再继续忙。',
  '我要跑一圈，把困意甩掉！',
  '接住这份活力！起来伸伸腿吧。',
];

const greetingLines = [
  '嘿嘿，被你发现啦！',
  '我坐好啦，今天也要开心！',
  '看着你呢，要摸摸头吗？',
  '汪！送你一个大大的笑。',
];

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
    if (typeof stored.remindersEnabled === 'boolean') {
      remindersEnabled = stored.remindersEnabled;
    }
    if (ACTIVITY_INTERVAL_OPTIONS.includes(stored.activityIntervalMs)) {
      activityIntervalMs = stored.activityIntervalMs;
    }
  } catch (error) {
    if (error.code !== 'ENOENT') debugLog('settings-load-failed', error.message);
  }

  if (process.env.MUZHIPET_REMINDER_MS) {
    activityIntervalMs = positiveEnv('MUZHIPET_REMINDER_MS', activityIntervalMs);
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
      remindersEnabled,
      activityIntervalMs,
    }, null, 2));
    fs.renameSync(temporaryPath, settingsPath);
  } catch (error) {
    debugLog('settings-save-failed', error.message);
  }
}

function windowSizeFor(nextScale = scale) {
  return {
    width: Math.round(BASE_WIDTH * nextScale + WINDOW_PAD * 2),
    height: Math.round(BASE_HEIGHT * nextScale + BUBBLE_SPACE + WINDOW_PAD),
  };
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function keepOnScreen(bounds) {
  const display = screen.getDisplayMatching(bounds).workArea;
  return {
    x: clamp(bounds.x, display.x, display.x + display.width - bounds.width),
    y: clamp(bounds.y, display.y, display.y + display.height - bounds.height),
    width: bounds.width,
    height: bounds.height,
  };
}

function randomItem(items) {
  return items[Math.floor(Math.random() * items.length)];
}

function chooseMotionStyle() {
  const override = process.env.MUZHIPET_MOTION_MODE;
  if (override === 'walk' || override === 'run') return override;
  return Math.random() < 0.5 ? 'walk' : 'run';
}

function sendMode(message) {
  if (!win || win.isDestroyed()) return;
  win.webContents.send('pet:mode', { mode: petMode, message });
}

function setPetMode(mode, message) {
  petMode = mode;
  if (mode !== 'walking') stopWalkingVisual();
  sendMode(message);
  debugLog('mode', mode);
}

function setWalkingVisual(isWalking, direction = 1) {
  if (!win || win.isDestroyed()) return;
  const nextDirection = direction < 0 ? -1 : 1;
  if (
    visualWalking === isWalking
    && (!isWalking || (
      visualDirection === nextDirection
      && visualMotionStyle === motionStyle
    ))
  ) return;

  visualWalking = isWalking;
  visualDirection = nextDirection;
  visualMotionStyle = motionStyle;
  win.webContents.send('pet:walking', {
    isWalking,
    direction: nextDirection,
    motionStyle,
  });
}

function stopWalkingVisual() {
  setWalkingVisual(false, visualDirection);
}

function clearWalk() {
  clearTimeout(settleTimer);
  settleTimer = null;
  walkTarget = null;
  walkRoute = [];
  walkVelocity = 0;
  walkPositionX = null;
  displayedWalkX = null;
  lastWalkTickAt = 0;
  turnPauseUntil = 0;
  motionReadyAt = 0;
  stopWalkingVisual();
}

function roundTripRoute() {
  const bounds = win.getBounds();
  const display = screen.getDisplayMatching(bounds).workArea;
  const leftX = display.x;
  const rightX = display.x + display.width - bounds.width;
  const distanceToLeft = Math.abs(bounds.x - leftX);
  const distanceToRight = Math.abs(rightX - bounds.x);
  const farX = distanceToLeft > distanceToRight ? leftX : rightX;
  return [farX, bounds.x];
}

function startNextLeg() {
  if (!win || walkRoute.length === 0) return false;
  const bounds = win.getBounds();
  const config = MOTION_CONFIGS[motionStyle];
  walkTarget = { x: walkRoute.shift(), y: bounds.y };
  walkVelocity = Math.min(config.startSpeed, config.speed);
  walkPositionX = bounds.x;
  displayedWalkX = bounds.x;
  lastWalkTickAt = Date.now();
  turnPauseUntil = 0;
  motionReadyAt = 0;
  setWalkingVisual(true, walkTarget.x < bounds.x ? -1 : 1);
  debugLog('walk-leg', `${motionStyle} ${bounds.x}->${walkTarget.x}`);
  return true;
}

function finishRoundTrip() {
  clearWalk();
  motionReadyAt = Number.POSITIVE_INFINITY;
  settleTimer = setTimeout(() => {
    settleTimer = null;
    setPetMode('sleeping');
  }, MOTION_SETTLE_MS);
  debugLog('round-trip-complete');
}

function tickWalk() {
  if (!win || win.isDestroyed() || petMode !== 'walking' || userDragging) return;

  const now = Date.now();
  if (!walkTarget) {
    if (now < motionReadyAt) return;
    if (now < turnPauseUntil) return;
    if (!startNextLeg()) finishRoundTrip();
    return;
  }

  const elapsedSeconds = Math.min(
    0.05,
    Math.max(0.001, (now - lastWalkTickAt) / 1000),
  );
  lastWalkTickAt = now;

  const dx = walkTarget.x - walkPositionX;
  const distance = Math.abs(dx);
  const config = MOTION_CONFIGS[motionStyle];

  if (distance <= Math.max(0.5, walkVelocity * elapsedSeconds)) {
    win.setPosition(walkTarget.x, walkTarget.y, false);
    walkTarget = null;
    walkVelocity = 0;
    walkPositionX = null;
    displayedWalkX = null;
    lastWalkTickAt = 0;
    stopWalkingVisual();

    if (walkRoute.length > 0) {
      turnPauseUntil = now + TURN_PAUSE_MS;
      debugLog('turn-pause');
    } else {
      finishRoundTrip();
    }
    return;
  }

  const targetSpeed = distance < config.brakeDistance
    ? Math.max(
      config.startSpeed,
      config.speed * (distance / config.brakeDistance),
    )
    : config.speed;
  const acceleration = 1 - Math.exp(-elapsedSeconds / config.accelerationSeconds);
  walkVelocity += (targetSpeed - walkVelocity) * acceleration;
  const stepX = Math.sign(dx) * Math.min(distance, walkVelocity * elapsedSeconds);
  walkPositionX += stepX;

  const nextX = Math.round(walkPositionX);
  if (nextX !== displayedWalkX) {
    displayedWalkX = nextX;
    win.setPosition(nextX, walkTarget.y, false);
  }
}

function scheduleNextReminder(delay = activityIntervalMs) {
  clearTimeout(reminderTimer);
  if (!remindersEnabled) {
    reminderTimer = null;
    nextReminderAt = 0;
    return;
  }

  nextReminderAt = Date.now() + delay;
  reminderTimer = setTimeout(() => {
    const started = beginReminderWalk();
    scheduleNextReminder(started ? activityIntervalMs : Math.min(10_000, activityIntervalMs));
  }, delay);
  debugLog('reminder-scheduled', `${delay}ms`);
}

function beginReminderWalk() {
  if (!win || !remindersEnabled || userDragging || petMode !== 'sleeping') return false;

  clearTimeout(sitTimer);
  clearWalk();
  motionStyle = chooseMotionStyle();
  walkRoute = roundTripRoute();
  motionReadyAt = Date.now() + MOTION_START_DELAY_MS;
  const lines = motionStyle === 'run' ? runReminderLines : reminderLines;
  setPetMode('walking', randomItem(lines));
  debugLog('reminder-start', motionStyle);
  return true;
}

function beginManualMotion(style) {
  if (!win || userDragging) return false;

  showPetWindow();
  clearTimeout(sitTimer);
  clearWalk();
  motionStyle = style === 'run' ? 'run' : 'walk';
  walkRoute = roundTripRoute();
  motionReadyAt = Date.now() + MOTION_START_DELAY_MS;
  const lines = motionStyle === 'run' ? runReminderLines : reminderLines;
  setPetMode('walking', randomItem(lines));
  if (remindersEnabled) scheduleNextReminder();
  debugLog('manual-motion', motionStyle);
  return true;
}

function sitForAttention() {
  clearTimeout(sitTimer);
  clearWalk();
  setPetMode('sitting', randomItem(greetingLines));
  sitTimer = setTimeout(() => setPetMode('sleeping'), SITTING_DURATION_MS);
  debugLog('clicked');
}

function setRemindersEnabled(nextValue) {
  remindersEnabled = Boolean(nextValue);
  if (remindersEnabled) {
    scheduleNextReminder();
  } else {
    clearTimeout(reminderTimer);
    clearWalk();
    setPetMode('sleeping');
    nextReminderAt = 0;
  }

  saveSettings();
  rebuildDockMenu();

  if (win && !win.isDestroyed()) {
    win.webContents.send('pet:reminder-state', { remindersEnabled, nextReminderAt });
  }
}

function setActivityInterval(nextIntervalMs) {
  if (!ACTIVITY_INTERVAL_OPTIONS.includes(nextIntervalMs)) return;
  activityIntervalMs = nextIntervalMs;
  remindersEnabled = true;
  scheduleNextReminder();
  saveSettings();
  rebuildDockMenu();
  debugLog('activity-interval', `${activityIntervalMs}ms`);
}

function startPetLoop() {
  clearInterval(walkTimer);
  walkTimer = setInterval(tickWalk, WALK_TICK_MS);
  setPetMode('sleeping');
  scheduleNextReminder();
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
  win.webContents.send('pet:scale', scale);
  saveSettings();
  rebuildDockMenu();
}

function applyAlwaysOnTop(nextValue) {
  alwaysOnTop = Boolean(nextValue);
  if (win && !win.isDestroyed()) {
    win.setAlwaysOnTop(alwaysOnTop, alwaysOnTop ? 'floating' : 'normal');
    win.webContents.send('pet:top-state', alwaysOnTop);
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

function intervalLabel(intervalMs) {
  const minutes = intervalMs / (60 * 1000);
  return minutes === 60 ? '1小时' : `${minutes}分钟`;
}

function activityIntervalMenuTemplate() {
  return [
    {
      label: '关闭自动活动',
      type: 'radio',
      checked: !remindersEnabled,
      click: () => setRemindersEnabled(false),
    },
    ...ACTIVITY_INTERVAL_OPTIONS.map((intervalMs) => ({
      label: intervalLabel(intervalMs),
      type: 'radio',
      checked: remindersEnabled && activityIntervalMs === intervalMs,
      click: () => setActivityInterval(intervalMs),
    })),
  ];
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

function rebuildDockMenu() {
  if (process.platform !== 'darwin' || !app.isReady() || !app.dock) return;

  app.dock.setMenu(Menu.buildFromTemplate([
    { label: '打开/显示桌宠', click: showPetWindow },
    {
      label: '隐藏桌宠',
      enabled: Boolean(win && !win.isDestroyed() && win.isVisible()),
      click: () => win?.hide(),
    },
    { type: 'separator' },
    { label: '立即走一圈', click: () => beginManualMotion('walk') },
    { label: '立即跑一圈', click: () => beginManualMotion('run') },
    {
      label: '宠物大小',
      submenu: sizeMenuTemplate(),
    },
    {
      label: `自动走路/奔跑间隔（${remindersEnabled ? intervalLabel(activityIntervalMs) : '已关闭'}）`,
      submenu: activityIntervalMenuTemplate(),
    },
    {
      label: '始终置顶',
      type: 'checkbox',
      checked: alwaysOnTop,
      click: (item) => applyAlwaysOnTop(item.checked),
    },
    { type: 'separator' },
    { label: '退出程序', role: 'quit' },
  ]));
}

function showContextMenu() {
  if (!win) return;

  const template = [
    { label: '立即走一圈', click: () => beginManualMotion('walk') },
    { label: '立即跑一圈', click: () => beginManualMotion('run') },
    { type: 'separator' },
    {
      label: '宠物大小',
      submenu: sizeMenuTemplate(),
    },
    {
      label: `自动走路/奔跑间隔（${remindersEnabled ? intervalLabel(activityIntervalMs) : '已关闭'}）`,
      submenu: activityIntervalMenuTemplate(),
    },
    {
      label: '始终置顶',
      type: 'checkbox',
      checked: alwaysOnTop,
      click: (item) => applyAlwaysOnTop(item.checked),
    },
    { label: '隐藏桌宠（从程序坞恢复）', click: () => win.hide() },
    { type: 'separator' },
    { label: '退出程序', role: 'quit' },
  ];

  Menu.buildFromTemplate(template).popup({ window: win });
}

function setMousePassthrough(shouldPassThrough) {
  if (!win || win.isDestroyed()) return;

  const passthrough = Boolean(shouldPassThrough);
  win.setIgnoreMouseEvents(passthrough, passthrough ? { forward: true } : undefined);
}

function createWindow() {
  const size = windowSizeFor();
  const workArea = screen.getPrimaryDisplay().workArea;

  win = new BrowserWindow({
    ...size,
    x: workArea.x + workArea.width - size.width - 80,
    y: workArea.y + workArea.height - size.height - 80,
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
  // The window includes transparent room for the speech bubble. Keep that
  // space click-through until the renderer reports that the pointer is over
  // the currently visible pet artwork.
  setMousePassthrough(true);
  win.loadFile(path.join(__dirname, 'index.html'));
  win.webContents.once('did-finish-load', startPetLoop);
  win.on('show', rebuildDockMenu);
  win.on('hide', rebuildDockMenu);
  win.on('closed', () => {
    win = null;
    rebuildDockMenu();
  });
}

app.whenReady().then(() => {
  loadSettings();
  if (process.platform === 'darwin' && app.dock) app.dock.show();
  createWindow();
  rebuildDockMenu();
});

app.on('activate', showPetWindow);

app.on('window-all-closed', () => {
  if (process.platform === 'darwin') return;
  app.quit();
});

app.on('before-quit', () => {
  clearInterval(walkTimer);
  clearTimeout(reminderTimer);
  clearTimeout(sitTimer);
  clearTimeout(settleTimer);
});

ipcMain.handle('pet:get-state', () => ({
  scale,
  alwaysOnTop,
  remindersEnabled,
  mode: petMode,
  motionStyle,
  nextReminderAt,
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
ipcMain.on('pet:clicked', sitForAttention);

ipcMain.on('pet:set-mouse-passthrough', (event, value) => {
  if (!win || event.sender !== win.webContents) return;
  setMousePassthrough(value);
});

ipcMain.on('pet:dragging', (_event, value) => {
  userDragging = Boolean(value);
  if (userDragging && petMode === 'walking') {
    clearWalk();
    setPetMode('sleeping');
  }
});
