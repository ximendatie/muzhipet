# 003 — Add a reduced-motion gait fallback

- **Status**: DONE
- **Commit**: unversioned (not a git repository)
- **Severity**: MEDIUM
- **Category**: Accessibility
- **Estimated scope**: 1 file, under 20 lines

## Problem

`src/style.css` has continuous walking, sitting, and breathing motion but no
`prefers-reduced-motion` branch.

## Target

Under `prefers-reduced-motion: reduce`, retain state opacity feedback while
removing decorative body movement. The operating-system window must still move
because it communicates the pet's route; the walking image may use its first
pose instead of cycling.

## Repo conventions to follow

- State visibility uses opacity on `.pet-sprite` and `.pet-state`.
- Existing opacity transitions are 160ms.

## Steps

1. Add a `@media (prefers-reduced-motion: reduce)` block to `src/style.css`.
2. Keep a static first-pose image layered with the animated WebP and select it
   in the reduced-motion media query.
3. Disable `sit-up` and `sleep-breathe`; keep the 160ms opacity transition.

## Boundaries

- Do NOT disable reminders or route movement.
- Do NOT remove all visual feedback.

## Verification

- **Mechanical**: `node --check src/renderer.js`.
- **Feel check**: emulate reduced motion in DevTools and confirm state changes
  still fade but the body no longer bobs or cycles.
- **Done when**: reduced-motion users see clear states without continuous local
  body animation.
