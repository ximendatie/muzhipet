// Run with Electron after npm run dist. Load the actual packaged entry point,
// preload and artwork, but never touch the installed pet's settings.
const { app, screen, BrowserWindow, nativeImage } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

const archive = path.resolve(process.argv[2] || path.join(__dirname, '../dist'),
  'mac-universal/牧之桌宠.app/Contents/Resources/app.asar');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'muzhipet-smoke-'));
const settings = path.join(profile, 'settings.json');
app.setPath('userData', profile);
fs.writeFileSync(settings, JSON.stringify({ clickThrough: true, scale: 0.5, response: 'look' }));
app.on('quit', () => fs.rmSync(profile, { recursive: true, force: true }));
setTimeout(() => app.exit(1), 25000);
require(path.join(archive, 'src/main.js'));

function item(label, menu = app.dock.getMenu()) {
  const match = menu.items.find(entry => entry.label.startsWith(label));
  assert(match, 'Missing menu item ' + label);
  return match;
}

async function until(predicate, message, timeout = 3000) {
  const deadline = Date.now() + timeout;
  while (!await predicate()) {
    if (Date.now() > deadline) throw new Error(message);
    await wait(40);
  }
}

app.whenReady().then(async () => {
  const icon = nativeImage.createFromPath(path.join(archive, 'build/icon.iconset/icon_256x256.png'));
  assert.deepEqual(icon.getSize(), { width: 256, height: 256 }, 'Packaged Dock artwork');
  const [win] = BrowserWindow.getAllWindows();
  const web = win.webContents;
  if (web.isLoading()) await new Promise(resolve => web.once('did-finish-load', resolve));
  const click = (label, menu) => {
    const entry = item(label, menu);
    entry.click(entry, win, {});
  };
  const faded = () => Math.abs(win.getOpacity() - 0.18) < 0.01;
  web.debugger.attach();
  await web.debugger.sendCommand('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
  });
  const visible = id => web.executeJavaScript(`!document.querySelector('#${id}').hidden`);
  await until(() => visible('breathe'), 'Packaged sleep video did not load');
  assert.equal(item('鼠标穿透').checked, true);
  await web.executeJavaScript("window.dispatchEvent(new MouseEvent('mousemove', {clientX:157, clientY:255}))");
  await until(faded, 'Hover did not fade the pet');
  await web.executeJavaScript("window.dispatchEvent(new MouseEvent('mousemove', {clientX:1, clientY:1}))");
  await until(() => win.getOpacity() === 1, 'Leaving the pet did not restore opacity');
  click('鼠标穿透');
  assert.equal(item('鼠标穿透').checked, false);
  assert(item('趴着抬头', item('点击回应').submenu).checked);
  await web.executeJavaScript("document.querySelector('#pet').click()");
  await until(() => visible('look'), 'Saved response was not restored');
  win.hide();
  await until(() => web.executeJavaScript("[...document.querySelectorAll('video')].every(v => v.paused)"),
    'Hidden window kept playing');
  win.showInactive();
  await until(() => visible('breathe'), 'Showing the window did not resume sleep');
  click('睡眠微动作');
  await until(() => visible('sleep'), 'Disabling sleep motion did not show the still');
  click('起身笑', item('点击回应').submenu);
  await web.executeJavaScript("document.querySelector('#pet').click()");
  await until(() => visible('smile'), 'Dock action did not select the smile video');

  const before = win.getBounds();
  await web.executeJavaScript("window.dispatchEvent(new WheelEvent('wheel', {deltaY:-100}))");
  await until(() => win.getBounds().width === 348, 'Zoom did not reach 58%');
  const zoomed = win.getBounds();
  assert.equal(zoomed.y + zoomed.height, before.y + before.height);
  click('当前屏幕左', item('摆放位置').submenu);
  const area = screen.getDisplayMatching(before).workArea;
  await until(() => {
    const { x, y, height } = win.getBounds();
    return x === area.x && y + height === area.y + area.height;
  }, 'Corner placement did not respect the work area');

  click('让开');
  assert(faded());
  item('立即恢复');
  await until(() => win.getOpacity() === 1, 'Temporary click-through did not expire', 12000);
  item('让开');
  assert(await web.executeJavaScript(`document.querySelector('#pet').dataset.mode === 'sleeping'
    && document.querySelector('#smile').ended && !document.querySelector('#smile').hidden
    && document.querySelector('#breathe').paused`), 'Static mode did not hold the last sleep frame');
  win.close();
  const saved = JSON.parse(fs.readFileSync(settings));
  assert.equal(saved.scale, 0.58);
  assert.equal(saved.clickThrough, false);
  assert.equal(saved.response, 'smile');
  assert.equal(saved.breathe, false);
  assert.equal(saved.position.x, area.x);
  console.log('Packaged assets, Dock actions, fade, zoom, positioning, timeout and settings passed.');
  app.exit(0);
}).catch(error => {
  console.error(error);
  app.exit(1);
});
