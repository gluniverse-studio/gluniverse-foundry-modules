# 0015 · The Tension Clock throws its own dice, not Dice So Nice's

Status: accepted (2026-11-29). Decided for the Tension Pool; kept when the feature moved
to Angry's Tension Clock the same day. Narrowed the same day again: the clock itself is
now drawn by the time tracker's HUD (2D, Ink and Signal), and this decision covers the
Tension Dice alone, which stay 3D: they drop and seat into the HUD's Sockets and are
thrown across the screen for a Clearing. Where this text says "the dial", read the HUD.

## Context

The Tension Clock exists to be felt: Tension Dice drop onto the dial one at a time,
bounce, strike what is there and seat in their Sockets, and are lifted out and poured
when the clock is cleared. The table has to see and hear it fill, so a die that lands
must stay where it lands.

Two ways to draw dice were weighed:

1. Spotlight Roll's route: build Dice So Nice dice in a private `DiceScene` and move
   them along scripted tumbles that land exactly on the rolled face. It needs Dice So
   Nice installed and visible on every client, and its dice have no physics, so they
   cannot bounce off the dial, knock each other or settle into a Socket.
2. A three.js scene of the feature's own, with rigid-body physics. Every client
   simulates its own throw; the faces are remapped after a hidden pre-run so each die
   settles on the GM's real result, which is how Dice So Nice itself makes physics
   agree with a roll.

## Decision

Option 2. The Tension Clock owns its scene, its dice and its physics, and does not
require Dice So Nice or `gluniverse-dice`.

- The GM's client makes the roll (a Foundry `Roll`); clients receive faces, never decide
  them. Physics only decides *how* a die gets to its face.
- How a die bounces on the way is a client's own business. Two screens may differ in the
  path; they always show the same Sockets filled and the same faces.
- The physics engine is Rapier (`@dimforge/rapier3d-compat`, the WASM build with the
  binary inlined, vendored under `scripts/vendor/`), the engine `gluniverse-dice` uses.
  cannon-es was a tenth of the size, but dice resting against each other jitter in it,
  and a die that twitches while it should be still is the one thing the feature cannot
  afford. It is loaded only while the feature is on.
- The scene is a suite WebGL context: registered with `Surfaces`, bound to the frame
  budget with a `SHED_ORDER`, claiming motion while dice move.

## Consequences

- The clock keeps working when the dice module is missing or broken, which on the dev
  box it was when this was decided.
- The feature carries a physics engine (about 2 MB) and its own die model, look and
  sounds; none of Dice So Nice's appearance settings reach it.
- A reload seats the dice where they belong without replaying their fall.
