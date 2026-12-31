const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muzhipet-window-'));
const settings = path.join(dir, 'settings.json');
fs.writeFileSync(settings, JSON.stringify({ scale: 0.5, alwaysOnTop: true, position: { x: 1500, y: 100 } }));
const app = new EventEmitter();
let menu;
app.dock = { show() {}, setIcon(icon) { this.icon = icon; }, setMenu(template) { menu = template; } };
Object.assign(app, { getPath: () => dir, whenReady: () => Promise.resolve(), isReady: () => true, quit() {} });
const screen = new EventEmitter();
let area = { x: 0, y: 0, width: 1000, height: 800 };
const secondary = { id: 2, label: 'Side', workArea: { x: -1200, y: 70, width: 1200, height: 880 } };
let dual = false;
screen.getPrimaryDisplay = () => ({ id: 1, workArea: area });
screen.getAllDisplays = () => dual ? [screen.getPrimaryDisplay(), secondary] : [screen.getPrimaryDisplay()];
screen.getDisplayNearestPoint = ({ x }) => dual && x < 0 ? secondary : screen.getPrimaryDisplay();
screen.getDisplayMatching = ({ x, width }) => screen.getDisplayNearestPoint({ x: x + width / 2 });
let win;
class Window extends EventEmitter {
  constructor(options) { super(); win = this; this.bounds = { x: options.x, y: options.y, width: options.width, height: options.height }; this.webContents = { send() {} }; }
  isDestroyed() { return false; }
  setAlwaysOnTop() {} setVisibleOnAllWorkspaces() {} loadFile() {}
  setIgnoreMouseEvents(pass, options) { this.pass = pass; this.forward = options?.forward; }
  setOpacity(value) { this.opacity = value; }
  getBounds() { return { ...this.bounds }; }
  setBounds(bounds) { this.bounds = { ...bounds }; this.emit('move'); }
  setPosition(x, y) { this.setBounds({ ...this.bounds, x, y }); }
  isVisible() { return !this.hidden; }
  hide() { this.hidden = true; this.emit('hide'); }
  showInactive() { this.hidden = false; this.emit('show'); }
}
const ipcMain = new EventEmitter();
ipcMain.handle = () => {};
const nativeImage = { createFromPath: file => ({ file, isEmpty: () => !fs.existsSync(file) }) };
const electron = { app, BrowserWindow: Window, Menu: { buildFromTemplate: items => items }, ipcMain, screen, nativeImage };
const filename = path.resolve(__dirname, '../src/main.js');
const source = fs.readFileSync(filename, 'utf8');
const timers = new Map();
function schedule(fn, delay) {
  const id = {};
  timers.set(id, { fn, delay });
  return id;
}
vm.runInNewContext(source, {
  require: name => name === 'electron' ? electron : require(name), __dirname: path.dirname(filename),
  process: { platform: 'darwin', env: {} }, console, setTimeout: schedule, clearTimeout: id => timers.delete(id),
});

const item = (label, items = menu) => items.find(i => i.label?.startsWith(label));
const position = label => item(label, item('摆放位置').submenu);
const send = (channel, ...args) => ipcMain.emit('pet:' + channel, { sender: win.webContents }, ...args);
const hit = value => send('set-mouse-passthrough', !value);

function testClickThrough() {
  assert.equal(path.basename(app.dock.icon.file), 'icon_256x256.png');
  assert.equal(item('鼠标穿透').checked, false);
  hit(true);
  assert.equal(win.pass, false);
  item('让开').click();
  assert.equal(win.pass, true);
  assert.equal(win.forward, true);
  assert.equal(win.opacity, 0.18);
  hit(false);
  assert.equal(win.opacity, 0.18, 'temporary mode stays faded outside the pet');
  hit(true);
  const timer = [...timers.values()].find(t => t.delay === 10000);
  timer.fn();
  assert.equal(win.pass, false, 'timer restores interaction without waiting for another move');
  assert.equal(win.opacity, 1);
  item('让开').click();
  item('立即恢复').click();
  assert.equal(win.pass, false);
  item('让开').click();
  item('鼠标穿透').click({ checked: true });
  assert(![...timers.values()].some(t => t.delay === 10000));
  assert.equal(JSON.parse(fs.readFileSync(settings)).clickThrough, true);
  assert.equal(win.pass, true);
  assert.equal(win.opacity, 0.18);
  hit(false);
  assert.equal(win.opacity, 1);
  hit(true);
  const before = win.getBounds();
  send('zoom', 1);
  send('drag', { x: 300, y: 300 }, { x: 50, y: 50 });
  assert.deepEqual(win.getBounds(), before);
  item('鼠标穿透').click({ checked: false });
  assert.equal(win.pass, false);
  hit(false);
  assert.equal(win.pass, true, 'transparent background still passes clicks');
}

function testPositioning() {
  const start = win.getBounds();
  send('zoom', 1);
  send('zoom', 1);
  assert.equal(win.bounds.width, 381);
  assert.equal(win.bounds.y + win.bounds.height, start.y + start.height);
  assert.equal(win.bounds.x + Math.floor(win.bounds.width / 2), start.x + start.width / 2);
  send('zoom', -1);
  send('zoom', -1);
  assert.deepEqual(win.getBounds(), start, 'zoom round trips without drift');
  dual = true;
  screen.emit('display-added');
  const offset = { x: 120, y: 180 };
  send('drag', { x: -1, y: 300 }, offset);
  assert.equal(win.bounds.x, -314, 'crossing the seam by one pixel selects the adjacent screen');
  send('drag', { x: -500, y: 400 }, offset);
  assert.deepEqual(win.getBounds(), { ...start, x: -620, y: 220 });
  position('当前屏幕左').click();
  assert.deepEqual(win.getBounds(), { ...start, x: -1200, y: 641 });
  item('隐藏桌宠').click();
  position('移到屏幕 1').click();
  assert(win.isVisible());
  assert.deepEqual(win.getBounds(), { ...start, x: 686, y: 491 });
  const stale = position('移到屏幕 2');
  stale.click();
  assert.equal(win.bounds.x, -314);
  dual = false;
  screen.emit('display-removed');
  assert.equal(win.bounds.x, 0);
  assert.equal(position('移到屏幕 2'), undefined);
  stale.click();
  assert.equal(win.bounds.x, 686, 'removed display falls back to primary');
}

setImmediate(() => {
  try {
    assert.equal(win.bounds.x, 686, 'saved position is clamped to the available display');
    win.setPosition(100, 200);
    win.emit('closed');
    assert.deepEqual(JSON.parse(fs.readFileSync(settings)).position, { x: 100, y: 200 }, 'position is saved even when closed immediately');
    app.emit('activate');
    assert.equal(win.bounds.x, 100, 'saved position is restored');
    assert.equal(win.bounds.y, 200, 'saved vertical position is restored');
    testClickThrough();
    testPositioning();
    area = { x: 0, y: 0, width: 200, height: 200 };
    screen.emit('display-removed');
    assert.equal(win.bounds.x, -57, 'oversized window stays horizontally centered');
    assert.equal(win.bounds.y, -109, 'oversized window stays aligned with the bottom');
    win.emit('closed');
    console.log('Position persistence, cross-display drag, recovery, zoom and click-through passed.');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
