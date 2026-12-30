const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const assert = require('node:assert/strict');

async function testSmile(reduced) {
  const pet = document.querySelector('#pet');
  const sleep = document.querySelector('#sleep');
  const stand = document.querySelector('#stand');
  const video = document.querySelector('#smile');
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function until(test, message, timeout = 2000) {
    const deadline = performance.now() + timeout;
    while (!test()) {
      if (performance.now() > deadline) throw new Error(message);
      await wait(30);
    }
  }

  await Promise.all([sleep.decode(), stand.decode()]);
  const pose = reduced ? sleep : video;
  await until(() => !pose.hidden && (reduced || video.readyState >= 2), 'Sleep pose not ready');
  const { x, y, width, height } = pose.getBoundingClientRect();
  pet.dispatchEvent(new MouseEvent('mousemove', {
    bubbles: true, clientX: x + width / 2, clientY: y + height * 0.8,
  }));
  await wait(650);
  if (pet.dataset.mode !== 'sleeping' || pose.hidden || !video.paused) {
    throw new Error('Hover interrupted sleep');
  }

  // Compare on a solid background so invisible RGB doesn't affect the
  // result. The PNG's full 1080px-wide box ends 36px above the baseline.
  const canvas = document.createElement('canvas');
  canvas.width = 680;
  canvas.height = 540;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  function snapshot(source) {
    ctx.fillStyle = '#273043';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (source === sleep) {
      const h = Math.round(540 * sleep.naturalHeight / sleep.naturalWidth);
      ctx.drawImage(sleep, 70, 522 - h, 540, h);
    } else {
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    }
    return ctx.getImageData(50, 300, 580, 240).data;
  }
  const reference = snapshot(sleep);
  function checkPose(label) {
    const pixels = snapshot(pose);
    let error = 0;
    for (let i = 0; i < pixels.length; i++) error += Math.abs(pixels[i] - reference[i]);
    const mean = error / (pixels.length * 0.75);
    if (mean > 4) throw new Error(`${label} differs from sleep.png (mean error ${mean})`);
  }
  checkPose('Opening frame');
  pet.click();
  await until(() => pet.dataset.mode === 'smiling', 'Click did not trigger a smile');
  if (reduced) {
    if (stand.hidden || !video.paused) throw new Error('Expected a standing still');
  } else {
    await until(() => video.currentTime > 0.2, 'Smile clip failed to start');
    if (video.hidden || !video.muted || video.loop || !stand.hidden) throw new Error('Invalid clip state');
    pet.click();
    if (video.currentTime < 0.2) throw new Error('Repeated click restarted playback');
    await until(() => video.currentTime >= video.duration * 0.55, 'Playback stalled', video.duration * 1000);
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.drawImage(video, 0, 0, 128, 100);
    const alpha = ctx.getImageData(0, 0, 128, 100).data.filter((_, i) => i % 4 === 3);
    const head = alpha.slice(0, 128 * 45);
    if (alpha.filter(a => a < 10).length < 2000 || head.filter(a => a > 220).length < 200) {
      throw new Error('Expected a transparent clip with a standing dog');
    }
  }
  await until(() => pet.dataset.mode === 'sleeping' && !pose.hidden && stand.hidden && video.paused,
    'Smile did not return to sleep', reduced ? 8000 : video.duration * 1000 + 500);
  if (!reduced && !video.ended) throw new Error('Expected the final video frame to remain visible');
  checkPose('Restored pose');
  pet.click();
  await until(() => pet.dataset.mode === 'smiling', 'Second greeting failed');
}

app.dock?.hide();
setTimeout(() => app.exit(1), 40000);
app.whenReady().then(async () => {
  const zooms = [];
  ipcMain.on('pet:zoom', (_event, direction) => zooms.push(direction));
  ipcMain.handle('pet:get-state', () => ({ scale: 0.3, hasSmileVideo: true }));
  const win = new BrowserWindow({
    show: false, transparent: true, frame: false, width: 230, height: 227,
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
    await web.executeJavaScript("document.querySelector('#sleep').decode()");
    const center = await web.capturePage({ x: 110, y: 176, width: 10, height: 10 });
    assert(!center.isEmpty() && center.toBitmap()[3] >= 240, 'Sleeping pet clipped at 30% scale');
    await web.executeJavaScript(`(${testSmile})(${reduced})`);
    zooms.length = 0;
    await web.executeJavaScript(`(async () => {
      const wheel = (deltaY, deltaX = 0, deltaMode = 0) =>
        window.dispatchEvent(new WheelEvent('wheel', { deltaX, deltaY, deltaMode }));
      wheel(0, 110);
      wheel(80, 110);
      wheel(1);
      wheel(29);
      wheel(30);
      wheel(-3, 0, WheelEvent.DOM_DELTA_LINE);
      wheel(-1, 0, WheelEvent.DOM_DELTA_PAGE);
      wheel(-10);
      await new Promise(resolve => setTimeout(resolve, 220));
      wheel(-50);
      await window.petApi.getState();
    })()`);
    assert.deepEqual(zooms, [-1, 1, 1], 'wheel zoom respects direction, units and gesture boundaries');
  }
  console.log('Sleep, hover, click, standing smile, transparency, replay, reduced motion and wheel zoom passed.');
  app.exit(0);
}).catch(error => {
  console.error(error);
  app.exit(1);
});
