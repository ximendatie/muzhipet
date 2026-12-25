// Run with node_modules/.bin/electron scripts/test-wake.js.
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');

// Runs inside the real renderer. Only the main process is simulated.
async function testWake(reduced) {
  const pet = document.querySelector('#pet');
  const sleep = pet.querySelector('.pet-sleeping');
  const video = pet.querySelector('video.pet-wake');
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const visible = el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const waking = () => pet.classList.contains('waking') && !video.paused && video.currentTime > 0.1;
  async function until(condition, message, timeout = 2000) {
    const deadline = performance.now() + timeout;
    while (!condition()) {
      if (video.error) throw new Error(video.error.message);
      if (performance.now() > deadline) throw new Error(message);
      await wait(30);
    }
  }

  await sleep.decode();
  const { x, y, width, height } = sleep.getBoundingClientRect();
  const hover = (u = 0.5, v = 0.5) => pet.dispatchEvent(new MouseEvent('mousemove', {
    bubbles: true, clientX: x + width * u, clientY: y + height * v,
  }));
  let plays = 0;
  let ended = false;
  video.addEventListener('play', () => plays++);
  video.addEventListener('ended', () => { ended = true; });
  if (reduced) {
    hover();
    await wait(700);
    if (plays) throw new Error('Reduced motion ignored');
    return;
  }

  hover(0.02, 0.05);
  await wait(500);
  if (plays) throw new Error('Transparent pixels triggered playback');
  hover();
  await wait(100);
  document.documentElement.dispatchEvent(new MouseEvent('mouseleave'));
  await wait(400);
  if (plays) throw new Error('Brief hover triggered playback');
  hover();
  await until(waking, 'Hover did not start playback');
  if (!video.muted || Math.abs(video.duration - 5) > 1) throw new Error('Expected a muted ~5s clip');
  await until(() => video.currentTime > 1.5 && visible(video), 'Video not visible during playback', 3000);

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.drawImage(video, 0, 0, 128, 64);
  const pixels = ctx.getImageData(0, 0, 128, 64).data;
  const alpha = pixels.filter((_, i) => i % 4 === 3);
  if (alpha.filter(a => a < 10).length < alpha.length / 10 ||
      alpha.filter(a => a > 245).length < alpha.length / 10) {
    throw new Error('Expected both transparent background and opaque subject');
  }

  await until(() => ended && !pet.classList.contains('waking') && visible(sleep) && !visible(video),
    'Playback did not restore the sleeping image', 7000);
  hover();
  await wait(800);
  if (plays !== 1) throw new Error('Repeated playback without leaving');
  document.documentElement.dispatchEvent(new MouseEvent('mouseleave'));
  hover();
  await until(waking, 'Re-entering did not wake the pet');
  pet.click();
  await until(() => pet.dataset.mode === 'sitting' && video.paused && !pet.classList.contains('waking'),
    'Click did not interrupt playback and switch to sitting');
}

app.dock?.hide();
setTimeout(() => {
  console.error('Timed out waiting for Electron wake test');
  app.exit(1);
}, 25000);
app.whenReady().then(async () => {
  ipcMain.handle('pet:get-state', () => ({ mode: 'sleeping', scale: 0.3 }));
  ipcMain.once('pet:clicked', event => event.sender.send('pet:mode', { mode: 'sitting' }));
  const win = new BrowserWindow({
    show: false, transparent: true, frame: false, width: 230, height: 267,
    webPreferences: { preload: path.resolve(__dirname, '../src/preload.js'), backgroundThrottling: false },
  });
  const web = win.webContents;
  await win.loadURL('about:blank');
  web.debugger.attach();
  for (const reduced of [false, true]) {
    await web.debugger.sendCommand('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }],
    });
    await win.loadFile(path.resolve(__dirname, '../src/index.html'));
    // A stale animation transform can clip the rendered dog even though
    // getBoundingClientRect() still reports a centered sleeping image.
    await web.executeJavaScript("document.querySelector('.pet-sleeping').decode()");
    const center = await web.capturePage({ x: 110, y: 216, width: 10, height: 10 });
    if (center.isEmpty() || center.toBitmap()[3] < 240) {
      throw new Error('Sleeping pet clipped at 30% scale');
    }
    await web.executeJavaScript(`(${testWake})(${reduced})`);
  }
  console.log('Wake playback, transparency, re-entry, click interruption and reduced motion passed.');
  app.exit(0);
}).catch(error => {
  console.error(error);
  app.exit(1);
});
