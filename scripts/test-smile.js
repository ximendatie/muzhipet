const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const assert = require('node:assert/strict');

async function testSmile(reduced) {
  const pet = document.querySelector('#pet');
  const sleep = document.querySelector('#sleep');
  const stand = document.querySelector('#stand');
  const video = document.querySelector('#smile');
  const look = document.querySelector('#look');
  const idle = document.querySelector('#breathe');
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function until(test, message, timeout = 2000) {
    const deadline = performance.now() + timeout;
    while (!test()) {
      if (performance.now() > deadline) throw new Error(message);
      await wait(30);
    }
  }

  await Promise.all([sleep.decode(), stand.decode()]);
  const pose = reduced ? sleep : idle;
  await until(() => !pose.hidden && (reduced || idle.readyState >= 2), 'Sleep pose not ready');
  if (reduced ? !idle.paused : !idle.loop || idle.paused || !idle.muted) throw new Error('Invalid idle playback');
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
      if (source.videoWidth !== 1360) throw new Error('Inconsistent clip width');
      const h = source.videoHeight / 2;
      ctx.drawImage(source, 0, canvas.height - h, canvas.width, h);
    }
    return ctx.getImageData(50, 300, 580, 240).data;
  }
  const reference = snapshot(sleep);
  function checkPose(label, source = pose) {
    const pixels = snapshot(source);
    let error = 0;
    for (let i = 0; i < pixels.length; i++) error += Math.abs(pixels[i] - reference[i]);
    const mean = error / (pixels.length * 0.75);
    if (mean > 4) throw new Error(`${label} differs from sleep.png (mean error ${mean})`);
  }
  if (!reduced) {
    const sample = async (seconds) => {
      idle.currentTime = seconds;
      await until(() => !idle.seeking, 'Could not sample the idle clip');
      ctx.clearRect(0, 0, 680, 540);
      ctx.drawImage(idle, 111, 99, 1138, 410, 0, 0, 597, 215);
      return ctx.getImageData(0, 0, 597, 215).data;
    };
    const start = await sample(0);
    const breath = await sample(16 / 12);
    const ear = await sample(94 / 12);
    function changed(frame, x, y, w, h) {
      let count = 0;
      for (let row = y; row < y + h; row++) {
        for (let col = x; col < x + w; col++) {
          const i = (row * 597 + col) * 4;
          if (Math.abs(start[i + 3] - frame[i + 3]) > 100) count++;
        }
      }
      return count;
    }
    if (changed(breath, 230, 5, 200, 60) < 300 || changed(ear, 70, 0, 115, 90) < 150) {
      throw new Error('Missing local chest or ear movement');
    }
    if (changed(breath, 0, 170, 597, 45) > 20 || changed(ear, 0, 170, 597, 45) > 20) {
      throw new Error('Paws or tail moved during sleep');
    }
    idle.currentTime = 0;
    await until(() => !idle.seeking, 'Could not seek the idle clip');
  }
  checkPose('Opening frame');
  async function checkLanding(clip, heldFrames) {
    // A perfect final frame can hide a second change of pose just before it.
    // Check each frame of the settled interval, including its first one.
    const frameTime = 1 / 24;
    for (let i = heldFrames; i > 0; i--) {
      clip.currentTime = clip.duration - (i - 0.5) * frameTime;
      await until(() => !clip.seeking && clip.readyState >= 2, 'Landing seek failed');
      checkPose(clip.id + ' frame -' + i, clip);
    }
  }
  pet.click();
  pet.click();
  await until(() => pet.dataset.mode === 'smiling', 'Click did not trigger a smile');
  if (reduced) {
    if (stand.hidden || !video.paused) throw new Error('Expected a standing still');
  } else {
    await until(() => video.currentTime > 0.2, 'Smile clip failed to start');
    if (!idle.paused || !look.paused) throw new Error('Multiple videos playing');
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
  checkPose('Restored pose');
  if (!reduced) {
    if (!video.ended) throw new Error('Smile did not finish');
    checkPose('Smile endpoint', video);
    await checkLanding(video, 10);
  }
  pet.click();
  if (reduced) {
    await until(() => !stand.hidden && idle.paused && look.paused && video.paused, 'Reduced greeting failed');
    return;
  }
  await until(() => pet.dataset.mode === 'looking' && look.currentTime > 0.2, 'Second greeting failed');
  if (!video.paused || !idle.paused || look.hidden || !look.muted || look.loop) throw new Error('Invalid look state');
  pet.click();
  await until(() => look.currentTime > 2, 'Head did not lift', 3500);
  ctx.clearRect(0, 0, 680, 540);
  ctx.drawImage(look, 111, 29, 1138, 540, 0, 0, 597, 283);
  const head = ctx.getImageData(0, 0, 300, 72).data;
  if (head.filter((v, i) => i % 4 === 3 && v > 200).length < 1500) throw new Error('Head did not lift');
  await until(() => look.ended && !idle.hidden && !idle.paused, 'Look did not return to sleep', 4000);
  checkPose('Look endpoint', look);
  await checkLanding(look, 6);
  pet.click();
  await until(() => !video.paused && !video.hidden, 'Alternation did not return to smile');
  document.dispatchEvent(new Event('visibilitychange'));
  await until(() => !idle.hidden && !idle.paused, 'Interrupted smile did not return to sleep');
  look.src = './missing-look.webm';
  pet.click();
  await until(() => look.error && !stand.hidden, 'Broken response did not fall back to a still');
  document.dispatchEvent(new Event('visibilitychange'));
  await until(() => !idle.hidden && !idle.paused, 'Interrupted fallback did not return to sleep');
  video.src = './missing-smile.webm';
  pet.click();
  await until(() => video.error && !stand.hidden, 'Missing smile did not fall back to a still');
  idle.src = './missing-idle.webm';
  document.dispatchEvent(new Event('visibilitychange'));
  await until(() => idle.error && !sleep.hidden && idle.paused, 'Broken sleep clip did not fall back to a still');
}

// Exercise Chromium's actual layout, subpixel rounding and video compositing.
// Comparing canvas samples alone misses a shift when only the layer changes.
async function testRenderedHandoff(win) {
  const web = win.webContents;
  await web.loadFile(path.resolve(__dirname, '../src/index.html'));
  await web.executeJavaScript(`Promise.all([...document.querySelectorAll('video')].map(async clip => {
    clip.preload = 'auto';
    if (clip.readyState < 2) await new Promise(resolve => clip.addEventListener('loadeddata', resolve, {once:true}));
    clip.pause();
    clip.currentTime = clip.loop ? 0.01 : clip.duration - 0.05;
    await new Promise(resolve => clip.addEventListener('seeked', resolve, {once:true}));
  }))`);
  for (const scale of [0.3, 0.5, 0.58, 0.75, 1, 1.25, 1.35, 1.8, 2.2]) {
    const width = Math.round(420 * scale + Math.max(52, 56 * scale) * 2);
    const height = Math.round(410 * scale + 104);
    win.setContentSize(width, height);
    web.send('pet:scale', scale);
    const crop = { x: 0, y: height - Math.ceil(160 * scale) - 26, width, height: Math.ceil(160 * scale) + 4 };
    let idle;
    for (const id of ['breathe', 'smile', 'look']) {
      await web.executeJavaScript(`new Promise(resolve => {
        for (const el of document.querySelector('#pet').children) el.hidden = el.id !== '${id}';
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
      })`);
      const bitmap = (await web.capturePage(crop)).resize({ width }).toBitmap();
      assert(bitmap.some((v, i) => i % 4 === 3 && v > 240), 'Empty render');
      if (!idle) idle = bitmap;
      assert.equal(bitmap.length, idle.length);
      let error = 0;
      for (let i = 0; i < bitmap.length; i++) error += Math.abs(bitmap[i] - idle[i]);
      const mean = error / bitmap.length;
      assert(mean < 2, `${id} shifts at ${scale}x (mean byte error ${mean})`);
    }
  }
}

app.dock?.hide();
setTimeout(() => app.exit(1), 55000);
app.whenReady().then(async () => {
  const zooms = [];
  ipcMain.on('pet:zoom', (_event, direction) => zooms.push(direction));
  let breathe = true;
  ipcMain.handle('pet:get-state', () => ({ scale: 0.3, motion: { response: 'alternate', breathe } }));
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
  breathe = false;
  await web.debugger.sendCommand('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
  });
  await testRenderedHandoff(win);
  console.log('Sleep, both responses, landing frames, fallback, reduced motion, zoom and nine rendered scales passed.');
  app.exit(0);
}).catch(error => {
  console.error(error);
  app.exit(1);
});
