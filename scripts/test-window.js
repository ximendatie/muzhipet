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
Object.assign(app, { getPath: () => dir, whenReady: () => Promise.resolve(), isReady: () => true, quit() {} });
const screen = new EventEmitter();
let area = { x: 0, y: 0, width: 1000, height: 800 };
screen.getPrimaryDisplay = () => ({ workArea: area });
screen.getDisplayMatching = () => ({ workArea: area });
let win;
class Window extends EventEmitter {
  constructor(options) { super(); win = this; this.bounds = { x: options.x, y: options.y, width: options.width, height: options.height }; this.webContents = { send() {} }; }
  isDestroyed() { return false; }
  setAlwaysOnTop() {} setVisibleOnAllWorkspaces() {} setIgnoreMouseEvents() {} loadFile() {}
  getBounds() { return { ...this.bounds }; }
  setBounds(bounds) { this.bounds = { ...bounds }; this.emit('move'); }
  setPosition(x, y) { this.setBounds({ ...this.bounds, x, y }); }
  isVisible() { return true; }
}
const ipcMain = new EventEmitter();
ipcMain.handle = () => {};
const electron = { app, BrowserWindow: Window, Menu: {}, ipcMain, screen };
const filename = path.resolve(__dirname, '../src/main.js');
const source = fs.readFileSync(filename, 'utf8');
vm.runInNewContext(source, { require: name => name === 'electron' ? electron : require(name), __dirname: path.dirname(filename), process, console, setTimeout, clearTimeout });

setImmediate(() => {
  try {
    assert.equal(win.bounds.x, 686, 'saved position is clamped to the available display');
    win.setPosition(100, 200);
    win.emit('closed');
    assert.deepEqual(JSON.parse(fs.readFileSync(settings)).position, { x: 100, y: 200 }, 'position is saved even when closed immediately');
    app.emit('activate');
    assert.equal(win.bounds.x, 100, 'saved position is restored');
    assert.equal(win.bounds.y, 200, 'saved vertical position is restored');
    area = { x: 0, y: 0, width: 200, height: 200 };
    screen.emit('display-removed');
    assert.equal(win.bounds.x, -57, 'oversized window stays horizontally centered');
    assert.equal(win.bounds.y, -109, 'oversized window stays aligned with the bottom');
    win.emit('closed');
    console.log('Position persistence and display recovery passed.');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
