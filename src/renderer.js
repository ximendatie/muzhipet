const pet = document.querySelector('#pet');
const bubble = document.querySelector('#bubble');
const root = document.documentElement;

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
  if (currentMode === 'sleeping') return pet.querySelector('.pet-sleeping');

  const isRun = pet.dataset.gait === 'run';
  if (pet.classList.contains('walking')) {
    return pet.querySelector(isRun ? '.pet-run-sprite' : '.pet-sprite');
  }
  return pet.querySelector(isRun ? '.pet-run-stand' : '.pet-walk-stand');
}

function pointerIsOverVisiblePet(point) {
  if (!point) return false;
  const artwork = visiblePetArtwork();
  if (!artwork) return false;

  const bounds = artwork.getBoundingClientRect();
  return point.x >= bounds.left
    && point.x <= bounds.right
    && point.y >= bounds.top
    && point.y <= bounds.bottom;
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
  clearTimeout(modeSwapTimer);
  pet.classList.remove('state-changing');
  pet.classList.add('switching-out');

  modeSwapTimer = setTimeout(() => {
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
});

document.documentElement.addEventListener('mouseleave', () => {
  lastPointerClient = null;
  syncMousePassthrough();
});

pet.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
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
