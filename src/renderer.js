const pet = document.querySelector('#pet');
const sleep = document.querySelector('#sleep');
const stand = document.querySelector('#stand');
const smile = document.querySelector('#smile');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const SMILE_DURATION_MS = 6500;

let currentScale = 0.5;
let artwork = sleep;
let smileTimer;
let frameCallback;
let drag = null;
let moved = false;
let pointer = null;
let passthrough = null;

// Only the dog's silhouette should intercept clicks on the desktop.
const mask = document.createElement('canvas');
mask.width = 128;
mask.height = 112;
const context = mask.getContext('2d', { willReadFrequently: true });
let maskValid = false;

function hitsPet() {
  if (!pointer) return false;
  const bounds = artwork.getBoundingClientRect();
  const x = (pointer.x - bounds.left) / bounds.width;
  const y = (pointer.y - bounds.top) / bounds.height;
  if (!(x >= 0 && x < 1 && y >= 0 && y < 1)) return false;
  if (!maskValid) {
    context.clearRect(0, 0, mask.width, mask.height);
    context.drawImage(artwork, 0, 0, mask.width, mask.height);
    maskValid = true;
  }
  return context.getImageData(x * mask.width, y * mask.height, 1, 1).data[3] > 32;
}

function syncMouse() {
  const next = !drag && !hitsPet();
  if (next === passthrough) return;
  passthrough = next;
  window.petApi.setMousePassthrough(next);
}

function trackVideoFrame() {
  maskValid = false;
  syncMouse();
  frameCallback = smile.requestVideoFrameCallback(trackVideoFrame);
}

function show(next, mode) {
  if (frameCallback != null) {
    smile.cancelVideoFrameCallback(frameCallback);
    frameCallback = null;
  }
  if (artwork !== next) {
    artwork.hidden = true;
    artwork = next;
    artwork.hidden = false;
  }
  pet.dataset.mode = mode;
  maskValid = false;
  if (next === smile && mode === 'smiling') trackVideoFrame();
  else syncMouse();
}

function rest() {
  clearTimeout(smileTimer);
  smile.pause();
  // The clip starts and ends on sleep.png. Keep the decoded frame on
  // screen so the browser never has to resample a different layer at rest.
  const ready = !smile.error && smile.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
  if (ready && !smile.ended && smile.currentTime > 0) smile.currentTime = 0;
  show(ready && !reducedMotion.matches ? smile : sleep, 'sleeping');
}

function showStillSmile() {
  show(stand, 'smiling');
  clearTimeout(smileTimer);
  smileTimer = setTimeout(rest, SMILE_DURATION_MS);
}

async function greet() {
  if (pet.dataset.mode !== 'sleeping' || !smile.paused) return;
  if (!smile.src || smile.error || reducedMotion.matches) return showStillSmile();

  try {
    smile.currentTime = 0;
    await smile.play();
    if (smile.paused) return;
    // A click can land mid-breath. Release that small stretch over the
    // opening frames instead of snapping back to the unscaled pose.
    const breath = getComputedStyle(smile).transform;
    show(smile, 'smiling');
    if (breath !== 'none') {
      smile.animate([{ transform: breath }, { transform: 'none' }], 180);
    }
  } catch (error) {
    if (error.name !== 'AbortError') showStillSmile();
  }
}

smile.addEventListener('loadeddata', () => {
  if (smile.paused && pet.dataset.mode === 'sleeping') rest();
});
smile.addEventListener('ended', rest);
smile.addEventListener('error', () => {
  if (pet.dataset.mode === 'sleeping') rest();
  else showStillSmile();
});
reducedMotion.addEventListener('change', rest);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) rest();
});

window.addEventListener('mousemove', (event) => {
  pointer = { x: event.clientX, y: event.clientY };
  syncMouse();
});

document.documentElement.addEventListener('mouseleave', () => {
  pointer = null;
  syncMouse();
});

pet.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  moved = false;
  drag = { id: event.pointerId, x: event.screenX, y: event.screenY };
  pet.setPointerCapture(event.pointerId);
  syncMouse();
});

pet.addEventListener('pointermove', (event) => {
  if (drag?.id !== event.pointerId) return;
  const dx = event.screenX - drag.x;
  const dy = event.screenY - drag.y;
  if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
  moved = true;
  window.petApi.moveBy(dx, dy);
  drag.x = event.screenX;
  drag.y = event.screenY;
});

pet.addEventListener('lostpointercapture', (event) => {
  if (drag?.id !== event.pointerId) return;
  drag = null;
  syncMouse();
});

pet.addEventListener('click', (event) => {
  if (!moved || event.detail === 0) greet();
});

function setScale(scale) {
  currentScale = scale;
  document.documentElement.style.setProperty('--scale', scale.toFixed(2));
  requestAnimationFrame(syncMouse);
}

window.addEventListener('wheel', (event) => {
  event.preventDefault();
  window.petApi.setScale(currentScale + (event.deltaY < 0 ? 0.08 : -0.08));
}, { passive: false });

window.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  window.petApi.showMenu();
});

window.petApi.onScale(setScale);
window.petApi.getState().then(({ scale, hasSmileVideo }) => {
  setScale(scale);
  if (hasSmileVideo) smile.src = '../assets/states/smile.webm';
});
syncMouse();
