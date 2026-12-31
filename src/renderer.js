const pet = document.querySelector('#pet');
const sleep = document.querySelector('#sleep');
const stand = document.querySelector('#stand');
const smile = document.querySelector('#smile');
const look = document.querySelector('#look');
const breathe = document.querySelector('#breathe');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const SMILE_DURATION_MS = 6500;

let artwork = sleep;
let motion;
let nextResponse = smile;
let playing = null;
let stillTimer;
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
  if (artwork instanceof HTMLVideoElement && artwork.readyState < 2) return false;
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
  // Only track moving contours while there's a pointer in the pet window.
  if (pointer && !drag && artwork instanceof HTMLVideoElement && !artwork.paused && frameCallback == null) {
    frameCallback = artwork.requestVideoFrameCallback(() => {
      frameCallback = null;
      maskValid = false;
      syncMouse();
    });
  }
  const next = !drag && !hitsPet();
  if (next === passthrough) return;
  passthrough = next;
  window.petApi.setMousePassthrough(next);
}

function show(next, mode) {
  if (frameCallback != null) {
    artwork.cancelVideoFrameCallback(frameCallback);
    frameCallback = null;
  }
  if (artwork !== next) {
    artwork.hidden = true;
    artwork = next;
    artwork.hidden = false;
  }
  pet.dataset.mode = mode;
  maskValid = false;
  syncMouse();
}

function stopPlayback() {
  clearTimeout(stillTimer);
  playing?.pause();
  playing = null;
}

function rest() {
  stopPlayback();
  if (document.hidden || reducedMotion.matches || breathe.error) {
    return show(sleep, 'sleeping');
  }
  // Keep the decoded sleeping pose until the first idle frame is ready.
  // Briefly inserting sleep.png here causes a second resampling of the fur.
  const finished = (artwork === smile || artwork === look) && artwork.ended;
  show(finished ? artwork : sleep, 'sleeping');
  if (motion?.breathe) playClip(breathe);
}

function showStillSmile() {
  stopPlayback();
  show(stand, 'smiling');
  stillTimer = setTimeout(rest, SMILE_DURATION_MS);
}

function playbackFailed(video) {
  if (playing !== video) return;
  if (video === breathe) {
    stopPlayback();
    show(sleep, 'sleeping');
  } else {
    showStillSmile();
  }
}

async function playClip(video) {
  // Leave the current artwork in place until the decoder has a frame.
  playing = video;
  try {
    video.currentTime = 0;
    await video.play();
    if (playing !== video || video.paused) return;
    if (video === breathe) {
      show(video, 'sleeping');
    } else {
      show(video, video === smile ? 'smiling' : 'looking');
    }
  } catch (error) {
    if (error.name !== 'AbortError') playbackFailed(video);
  }
}

function greet() {
  if (document.hidden || pet.dataset.mode !== 'sleeping') return;
  const selected = motion?.response === 'look' ? look : motion?.response === 'smile' ? smile : nextResponse;
  stopPlayback();
  if (reducedMotion.matches) return showStillSmile();
  nextResponse = selected === smile ? look : smile;
  if (selected.error) return showStillSmile();
  // Lock out repeated clicks while the requested clip is still loading.
  pet.dataset.mode = 'loading';
  playClip(selected);
}

function setMotion(settings) {
  const changed = motion?.breathe !== settings.breathe;
  motion = settings;
  if (changed && pet.dataset.mode === 'sleeping') rest();
}

for (const video of [breathe, look, smile]) {
  video.addEventListener('error', () => playbackFailed(video));
  video.addEventListener('ended', () => {
    if (playing === video) rest();
  });
}
reducedMotion.addEventListener('change', rest);
document.addEventListener('visibilitychange', rest);

window.addEventListener('mousemove', (event) => {
  pointer = { x: event.clientX, y: event.clientY };
  syncMouse();
});

document.documentElement.addEventListener('mouseleave', () => {
  pointer = null;
  maskValid = false;
  syncMouse();
});

pet.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  moved = false;
  drag = {
    id: event.pointerId, x: event.screenX, y: event.screenY,
    offset: { x: event.clientX, y: event.clientY },
  };
  pet.setPointerCapture(event.pointerId);
  syncMouse();
});

pet.addEventListener('pointermove', (event) => {
  if (drag?.id !== event.pointerId) return;
  const dx = event.screenX - drag.x;
  const dy = event.screenY - drag.y;
  if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
  moved = true;
  window.petApi.drag({ x: event.screenX, y: event.screenY }, drag.offset);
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
  document.documentElement.style.setProperty('--scale', scale.toFixed(2));
  requestAnimationFrame(syncMouse);
}

// A trackpad sends many tiny deltas, including a tail after fingers lift.
let wheelDistance = 0;
let lastWheelTime = 0;
window.addEventListener('wheel', (event) => {
  event.preventDefault();
  if (drag || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
  const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 20
    : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? 60 : 1;
  if (event.timeStamp - lastWheelTime > 180 || wheelDistance * event.deltaY < 0) wheelDistance = 0;
  lastWheelTime = event.timeStamp;
  wheelDistance += event.deltaY * unit;
  if (Math.abs(wheelDistance) < 60) return;
  window.petApi.zoom(-Math.sign(wheelDistance));
  wheelDistance = 0;
}, { passive: false });

window.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  window.petApi.showMenu();
});

window.petApi.onScale(setScale);
window.petApi.onMotion(setMotion);
window.petApi.getState().then(({ scale, motion }) => {
  setScale(scale);
  setMotion(motion);
});
syncMouse();
