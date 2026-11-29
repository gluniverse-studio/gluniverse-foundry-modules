/**
 * Tension Dice — names and numbers. Pure: no DOM, no three, no world.
 *
 * The check tool, the stage, the tracks and the HUD all read this one file, so
 * an event cannot be spelled one way where it is fired and another where it is
 * heard, and a timing cannot be approved in one place and played from another.
 */

/** The id this renderer uses on the frame budget, the motion claim and the surface registry. */
export const DICE_ID = "tension-dice";

/** Sockets on the rim; there are never more than six Tension Dice. */
export const SOCKETS = 6;

/**
 * Everything the stage announces. Listen with `stage.on(EVENTS.X, fn)`.
 * Times in a payload are milliseconds on the wall clock from the start of the
 * action; positions are viewport CSS px.
 */
export const EVENTS = Object.freeze({
  /** An action starts. `{ action, id, schedule }`: when its beats will land (see index.mjs). */
  PLAN: "plan",
  /** A die hits something. `{ action, kind, index, power, hold, heavy, first, x, y }`. */
  CONTACT: "contact",
  /** While a hit rings, once per changed frame: `{ scale, x, y, shakeX, shakeY, floorX, floorY }`. */
  RECOIL: "recoil",
  /** Clearing: the dice leave their Sockets. `{ action }`. */
  LIFT: "lift",
  /** Clearing: the dice are in the air over the band. `{ action }`. */
  THROW: "throw",
  /** The rolled dice are at rest and the 1s light. `{ action, faces, ones, points }`. */
  SETTLED: "settled",
  /** The rolled dice start to leave (Clearing, single), or the 1s go dark (Risky). `{ action }`. */
  EXIT: "exit",
  /** The action is over. `{ action, id, interrupted }`. */
  DONE: "done",
  /** The WebGL context was lost or rebuilt. `{ state: "lost" | "restored" | "unavailable" }`. */
  CONTEXT: "context",
});

/** What the stage can be asked to do; the `action` on every event. */
export const ACTIONS = Object.freeze({
  SEAT: "seat",
  UNSEAT: "unseat",
  RISKY: "risky",
  SINGLE: "single",
  CLEARING: "clearing",
  SEVERITY: "severity",
});

/** What a die hit (`kind` on a contact). */
export const CONTACTS = Object.freeze({
  /** A seating die strikes its Socket: the big one. */
  SEAT: "seat",
  /** The same die's one small bounce coming down again. */
  TAP: "tap",
  /** A Risky die lands back in its Socket. */
  HOP: "hop",
  /** The single die of an empty clock lands on the hub. */
  HUB: "hub",
  /** A thrown die touches the band; `first` marks the one that takes the hitstop. */
  FLOOR: "floor",
});

/** The looks a seated die can wear. A lit 1 is never a resting look. */
export const LOOKS = Object.freeze({ NORMAL: "normal", COMBAT: "combat" });

/**
 * What the renderer gives up under load, cheapest to lose first. Bound to the
 * shared frame clock with `Budget.ladder(DICE_ID, SHED_ORDER)` in index.mjs.
 *
 *   sparks        the contact's sparks and its second, heat-coloured ring
 *   shadowDetail  the shadow map drops from 4096 to 1024
 *   resolution    the drawing buffer drops to one buffer pixel per CSS pixel
 *   shadows       no shadow pass at all
 *   physics       rolls take the scripted path: no Rapier pre-run to stall a frame
 */
export const SHED_ORDER = Object.freeze(["sparks", "shadowDetail", "resolution", "shadows", "physics"]);

/** The camera's tilt off the vertical, degrees: enough to see a die's front face. */
export const TILT_DEG = 27;

/** A thrown die's edge in CSS px on a 1080-high viewport; it scales with the viewport's height. */
export const UNIT_PX = 116;

/** Gravity (die edges per s²) and the pre-run's rate. */
export const GRAVITY = 62;
export const SIM_HZ = 240;

/** The resin die as a body. */
export const PHYS = Object.freeze({ restitution: 0.36, friction: 0.42, density: 1.2 });

/**
 * The approved timings (docs/TENSION_CLOCK.md, "A die arrives with weight"),
 * in SECONDS because every track runs on a clock in seconds. Pairs are
 * [first die, sixth die]: each die hits harder as the clock fills.
 */
export const TIMING = Object.freeze({
  seat: Object.freeze({
    pop: 0.09,            // it appears large over its Socket
    hold: [0.13, 0.22],   // the wind-up
    fall: 0.085,          // cubic ease-in: nearly nothing, then all of it
    stopFrames: [3, 6],   // the hitstop, in 60ths: 50 → 100 ms
    bounce: 0.15,         // one bounce
    snap: 0.1,            // and it is seated
    gap: 0.14,            // between two dice seated by one advance
  }),
  /** The dial's recoil after a seat: it compresses, shoves, and overshoots once. */
  recoil: Object.freeze({ squash: [0.035, 0.075], shove: [1.5, 4], overshoot: 0.3 }),
  /** The HUD's shake after a seat (px at HUD scale 1), decaying. */
  shake: Object.freeze({ px: [1.4, 7.6], decay: 0.32 }),
  /** Hitstops of the rolls, in 60ths of a second. */
  hopStopFrames: 2,
  hubStopFrames: 3,
  throwStopFrames: 4,
  /** A hop's rocking plays faster once it has landed: it settles, it does not wander. */
  hopSettle: 1.5,
  hopStagger: 0.055,
  /** The Clearing. */
  clearAfterSeat: 0.12,   // the lift starts this long after the sixth settles
  lift: 0.34,
  leap: 0.56,
  resultAfter: 0.2,       // the 1s light this long after the last die is still (Clearing)
  rollResultAfter: 0.12,  // … and after a Risky or a single die
  clearingHold: 2.7,      // the result stays on the band
  riskyHold: 2.3,
  singleHold: 1.9,
  exit: 0.5,
  singleExit: 0.35,
  /** A Complication's Severity: two dice hurled onto the band from above the table. */
  severityIn: 0.36,       // they come out of the dark, growing, before the throw proper
  severityHold: 3.8,      // the Severity stays on the band: it is read aloud
  severityResultAfter: 0.26,
  unseat: 0.32,
});

/** How long a roll waits for Rapier to finish loading before it takes the scripted path (ms). */
export const PHYSICS_WAIT_MS = 900;

/** The band a Clearing is thrown on, in 1080-high units (the approved preview's). */
export const BAND = Object.freeze({
  centreY: 0.525,     // of the viewport's height
  height: 340,        // the HUD's band
  halfDepth: 128,     // the dice's floor inside it
  halfWidth: 0.372,   // of the viewport's width …
  maxHalfUnits: 7.2,  // … and never wider than this many die edges
  callOut: 610,       // the left edge of the dice's floor: room for the call-out
});
