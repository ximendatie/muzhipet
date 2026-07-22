# 002 — Make desktop movement time-based and continuous

- **Status**: DONE
- **Commit**: unversioned (not a git repository)
- **Severity**: HIGH
- **Category**: Performance, physicality
- **Estimated scope**: 1 file, about 50 lines

## Problem

Window movement is updated at 33Hz and rounds from the operating system's
integer position on every tick. This discards fractional progress and makes
speed depend on timer cadence.

```js
// src/main.js:30, 175 — current
const WALK_TICK_MS = 30;
walkVelocity += (brakingSpeed - walkVelocity) * 0.14;
const stepX = Math.sign(dx) * Math.min(distance, walkVelocity);
x: Math.round(bounds.x + stepX),
```

The fixed 700ms midpoint pause also reads as a stall rather than a turn.

## Target

Update at 16ms, express velocity in pixels per second, and retain a fractional
logical X position across ticks. Integrate distance using elapsed wall-clock
time capped at 50ms. Use an exponential acceleration time constant so behavior
is stable across timer jitter. Preserve the current cruise speed of 80px/s.
Reduce the turn pause from 700ms to 180ms.

```js
const WALK_TICK_MS = 16;
const WALK_SPEED_PX_PER_SECOND = 80;
const TURN_PAUSE_MS = 180;
const elapsedSeconds = Math.min(0.05, (now - lastWalkTickAt) / 1000);
const acceleration = 1 - Math.exp(-elapsedSeconds / 0.12);
walkVelocity += (targetSpeed - walkVelocity) * acceleration;
walkPositionX += Math.sign(dx) * Math.min(distance, walkVelocity * elapsedSeconds);
```

## Repo conventions to follow

- Environment variables remain available for accelerated verification.
- `setWalkingVisual` remains event-driven and must not send IPC every frame.
- Route and reminder ownership stays in the Electron main process.

## Steps

1. Rename the speed environment override to pixels per second while retaining
   `MUZHIPET_WALK_SPEED` compatibility.
2. Add `walkPositionX` and `lastWalkTickAt` state. Initialize them at each leg.
3. Integrate the fractional X position from elapsed time in `tickWalk` and only
   round at the final `win.setPosition` call.
4. Avoid `screen.getDisplayMatching` during each frame; route endpoints are
   already clamped.
5. Reset fractional movement state in `clearWalk`, drag cancellation, and route
   completion.
6. Change the default turn pause to 180ms.

## Boundaries

- Do NOT move the pet vertically.
- Do NOT change the route endpoints or 15-minute reminder interval.
- Do NOT add a physics or animation dependency.

## Verification

- **Mechanical**: `node --check src/main.js`.
- **Feel check**: run with `MUZHIPET_REMINDER_MS=1000 MUZHIPET_WALK_SPEED=400`
  and record the screen at 60 FPS. Confirm movement advances on nearly every
  display refresh, acceleration and braking are monotonic, and the turn does not
  resemble a frozen frame.
- **Done when**: a timer delay changes elapsed distance, not walking speed, and
  fractional position survives integer window placement.
