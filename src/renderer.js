const pet = document.querySelector('#pet');
const bubble = document.querySelector('#bubble');
const root = document.documentElement;
const sleepImage = pet.querySelector('.pet-sleeping');
const wakeVideo = pet.querySelector('.pet-wake');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const WAKE_DELAY_MS = 280;

let currentScale = 0.5;
let currentMode = 'sleeping';
let dragging = false;
let pointerId = null;
let lastPoint = null;
let moved = false;
let bubbleTimer = null;
let lastPointerClient = null;
let mousePassthrough = null;
const transitionTimers = new Map();
let modeSwapTimer = null;
let pendingMode = null;
let wakeTimer = null;
let wakeFrame = null;
let greetedOnHover = false;

function restartTransition(className, durationMs) {
  pet.classList.remove(className);
  void pet.offsetWidth;
  pet.classList.add(className);

  clearTimeout(transitionTimers.get(className));
  transitionTimers.set(className, setTimeout(() => {
    pet.classList.remove(className);
    transitionTimers.delete(className);
  }, durationMs));
}

function visiblePetArtwork() {
  if (currentMode === 'sitting') return pet.querySelector('.pet-sitting');
  if (currentMode === 'sleeping') return pet.classList.contains('waking') ? wakeVideo : sleepImage;

  const isRun = pet.dataset.gait === 'run';
  if (pet.classList.contains('walking')) {
    return pet.querySelector(isRun ? '.pet-run-sprite' : '.pet-sprite');
  }
  return pet.querySelector(isRun ? '.pet-run-stand' : '.pet-walk-stand');
}

// The video includes transparent headroom above the sleeping dog. Only
// intercept desktop clicks where the current pose has visible pixels.
const mask = document.createElement('canvas');
mask.width = 128;
mask.height = 80;
const maskContext = mask.getContext('2d', { willReadFrequently: true });
let maskSource = null;

function hitsSleepingPose(artwork, x, y) {
  if (maskSource !== artwork) {
    maskContext.clearRect(0, 0, mask.width, mask.height);
    maskContext.drawImage(artwork, 0, 0, mask.width, mask.height);
    maskSource = artwork;
  }
  return maskContext.getImageData(x * mask.width, y * mask.height, 1, 1).data[3] > 32;
}

function pointerIsOverVisiblePet(point) {
  if (!point) return false;
  const artwork = visiblePetArtwork();
  if (!artwork) return false;

  const bounds = artwork.getBoundingClientRect();
  if (point.x < bounds.left || point.x >= bounds.right
    || point.y < bounds.top || point.y >= bounds.bottom) return false;
  return currentMode !== 'sleeping' || hitsSleepingPose(artwork,
    (point.x - bounds.left) / bounds.width, (point.y - bounds.top) / bounds.height);
}

function syncMousePassthrough() {
  const shouldPassThrough = !dragging && !pointerIsOverVisiblePet(lastPointerClient);
  if (shouldPassThrough === mousePassthrough) return;
  mousePassthrough = shouldPassThrough;
  window.petApi.setMousePassthrough(shouldPassThrough);
}

function syncMousePassthroughAfterLayout() {
  requestAnimationFrame(syncMousePassthrough);
}

function cancelWakeTimer() {
  clearTimeout(wakeTimer);
  wakeTimer = null;
}

function stopWake() {
  cancelWakeTimer();
  if (wakeFrame !== null) wakeVideo.cancelVideoFrameCallback(wakeFrame);
  wakeFrame = null;
  wakeVideo.pause();
  pet.classList.remove('waking');
  syncMousePassthroughAfterLayout();
}

function trackWakeFrame() {
  if (!pet.classList.contains('waking')) return;
  maskSource = null;
  syncMousePassthrough();
  wakeFrame = wakeVideo.requestVideoFrameCallback(trackWakeFrame);
}

function canWake() {
  return currentMode === 'sleeping' && !pendingMode && !dragging
    && !reducedMotion.matches && !wakeVideo.error && !document.hidden;
}

function updateWakeHover() {
  if (mousePassthrough) {
    greetedOnHover = false;
    cancelWakeTimer();
    return;
  }
  if (!canWake() || greetedOnHover) return;
  greetedOnHover = true;
  if (!wakeVideo.paused) return;
  wakeTimer = setTimeout(() => {
    wakeTimer = null;
    if (!canWake() || !pointerIsOverVisiblePet(lastPointerClient)) return;
    wakeVideo.currentTime = 0;
    wakeVideo.play().catch(stopWake);
  }, WAKE_DELAY_MS);
}

// Keep the still visible until the decoder has a frame to present.
wakeVideo.addEventListener('playing', () => {
  if (!canWake()) return stopWake();
  if (pet.classList.contains('waking')) return;
  pet.classList.add('waking');
  trackWakeFrame();
});
wakeVideo.addEventListener('ended', stopWake);
wakeVideo.addEventListener('error', stopWake);
reducedMotion.addEventListener('change', stopWake);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    greetedOnHover = false;
    stopWake();
  }
});

function setScale(scale) {
  currentScale = Math.min(2.2, Math.max(0.3, scale));
  root.style.setProperty('--scale', currentScale.toFixed(2));
  syncMousePassthroughAfterLayout();
}

function showBubble(text) {
  if (!text) return;
  bubble.textContent = text;
  bubble.classList.add('show');
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(() => bubble.classList.remove('show'), 3600);
}

function setMode(state) {
  if (!state || !['walking', 'sitting', 'sleeping'].includes(state.mode)) return;
  showBubble(state.message);
  if (state.mode === currentMode && pendingMode === null) return;

  pendingMode = state.mode;
  cancelWakeTimer();
  clearTimeout(modeSwapTimer);
  pet.classList.remove('state-changing');
  pet.classList.add('switching-out');

  modeSwapTimer = setTimeout(() => {
    stopWake();
    const previousMode = currentMode;
    currentMode = pendingMode;
    pendingMode = null;
    pet.dataset.mode = currentMode;
    pet.dataset.transition = `${previousMode}-to-${currentMode}`;
    if (currentMode !== 'walking') pet.classList.remove('walking');
    pet.classList.remove('switching-out');
    restartTransition('state-changing', 580);
    syncMousePassthroughAfterLayout();
  }, 190);
}

function setWalking(state) {
  if (!state || !state.isWalking || dragging || currentMode !== 'walking') {
    pet.classList.remove('walking');
    syncMousePassthroughAfterLayout();
    return;
  }

  const nextGait = state.motionStyle === 'run' ? 'run' : 'walk';
  const previousGait = pet.dataset.gait;
  if (previousGait !== nextGait && pet.classList.contains('walking')) {
    restartTransition('gait-changing', 400);
  }
  pet.dataset.gait = nextGait;
  pet.classList.add('walking');
  pet.dataset.direction = state.direction < 0 ? 'left' : 'right';
  syncMousePassthroughAfterLayout();
}

window.addEventListener('mousemove', (event) => {
  lastPointerClient = { x: event.clientX, y: event.clientY };
  syncMousePassthrough();
  updateWakeHover();
});

document.documentElement.addEventListener('mouseleave', () => {
  lastPointerClient = null;
  syncMousePassthrough();
  updateWakeHover();
});

pet.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  cancelWakeTimer();
  dragging = true;
  moved = false;
  pointerId = event.pointerId;
  lastPoint = { x: event.screenX, y: event.screenY };
  pet.classList.remove('walking');
  syncMousePassthrough();
  window.petApi.setDragging(true);
  pet.setPointerCapture(pointerId);
});

pet.addEventListener('pointermove', (event) => {
  if (!dragging || event.pointerId !== pointerId) return;

  const dx = event.screenX - lastPoint.x;
  const dy = event.screenY - lastPoint.y;
  if (Math.abs(dx) + Math.abs(dy) > 1) {
    window.petApi.moveBy(dx, dy);
    moved = true;
    lastPoint = { x: event.screenX, y: event.screenY };
  }
});

function stopDrag(event) {
  if (!dragging || event.pointerId !== pointerId) return;
  dragging = false;
  try {
    pet.releasePointerCapture(pointerId);
  } catch {
    // Pointer capture may already be gone if the window lost focus.
  }
  pointerId = null;
  window.petApi.setDragging(false);
  lastPointerClient = { x: event.clientX, y: event.clientY };
  syncMousePassthrough();
}

pet.addEventListener('pointerup', stopDrag);
pet.addEventListener('pointercancel', stopDrag);
pet.addEventListener('click', () => {
  if (!moved) window.petApi.sitForAttention();
});

window.addEventListener('wheel', (event) => {
  event.preventDefault();
  const step = event.deltaY < 0 ? 0.08 : -0.08;
  window.petApi.setScale(currentScale + step);
}, { passive: false });

window.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  cancelWakeTimer();
  window.petApi.showMenu();
});

window.petApi.onScale(setScale);
window.petApi.onWalking(setWalking);
window.petApi.onMode(setMode);

window.petApi.getState().then((state) => {
  setScale(state.scale);
  setMode({ mode: state.mode });
  pet.dataset.gait = state.motionStyle === 'run' ? 'run' : 'walk';
  syncMousePassthroughAfterLayout();
});

syncMousePassthrough();
