# 001 — Replace the stepped gait with a smooth walk cycle

- **Status**: DONE
- **Commit**: unversioned (not a git repository)
- **Severity**: HIGH
- **Category**: Performance, cohesion, physicality
- **Estimated scope**: 3 files plus one generated raster asset

## Problem

The current gait exposes six source poses over 720ms, which renders at roughly
8.3 visible frames per second. Each pose holds for about 120ms and then snaps.

```css
/* src/style.css:105 — current */
.pet.walking {
  animation: walk-sway 720ms ease-in-out infinite;
}

.pet.walking .pet-sprite {
  animation: walk-cycle 720ms steps(5, end) infinite;
}
```

The separate four-phase `walk-sway` motion is not phase-locked to the six gait
poses, so the body's vertical motion can contradict the footfall shown in the
sprite.

## Target

Create a 12-frame transparent animated WebP from distinct, anatomically
believable side-profile walking poses. Play the asset at approximately 16.7 FPS
with a 720ms loop. Use the gait asset's body motion as the single source of
truth and remove `walk-sway` and `walk-cycle` CSS keyframes.

## Repo conventions to follow

- Walking assets live under `assets/walk/`.
- Walking state is selected by `.pet[data-mode="walking"] .pet-sprite` in
  `src/style.css`.
- Direction continues to use `transform: scaleX(-1)` on `.pet-sprite`.

## Steps

1. Generate 12 distinct consecutive gait poses with consistent identity,
   baseline, scale, and a seamless last-to-first transition.
2. Remove the chroma background, normalize each pose to 500x330, and encode
   the 12 frames as `assets/walk/walk-12-smooth.webp` at 60ms per frame.
3. Replace the sprite-sheet `<span>` in `src/index.html` with an `<img>` whose
   source is `../assets/walk/walk-12-smooth.webp`.
4. In `src/style.css`, remove the background sprite declaration, `walk-cycle`,
   `walk-sway`, and both walking keyframe rules. Keep direction flipping.
5. Add `will-change: transform` only to the visible walk image.

## Boundaries

- Do NOT change sitting or sleeping assets.
- Do NOT change reminder timing or click behavior.
- Do NOT add a runtime dependency.

## Verification

- **Mechanical**: `node --check src/main.js && node --check src/renderer.js`.
- **Feel check**: run an accelerated reminder, record at 60 FPS, and inspect the
  paws frame by frame. No pose may hold for 100ms or more, no duplicate closing
  frame may cause a hitch, and the body must not bob independently of the legs.
- **Done when**: the visible gait plays at 12 frames per 720ms and loops without
  a closing-frame snap, duplicate paws, or blended legs.
