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

function setScale(scale) {
  currentScale = Math.min(2.2, Math.max(0.3, scale));
  root.style.setProperty('--scale', currentScale.toFixed(2));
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
  currentMode = state.mode;
  pet.dataset.mode = currentMode;
  if (currentMode !== 'walking') pet.classList.remove('walking');
  showBubble(state.message);
}

function setWalking(state) {
  if (!state || !state.isWalking || dragging || currentMode !== 'walking') {
    pet.classList.remove('walking');
    return;
  }

  pet.dataset.gait = state.motionStyle === 'run' ? 'run' : 'walk';
  pet.classList.add('walking');
  pet.dataset.direction = state.direction < 0 ? 'left' : 'right';
}

pet.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  dragging = true;
  moved = false;
  pointerId = event.pointerId;
  lastPoint = { x: event.screenX, y: event.screenY };
  pet.classList.remove('walking');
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
});
