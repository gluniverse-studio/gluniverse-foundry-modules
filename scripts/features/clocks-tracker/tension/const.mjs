/**
 * The Tension Clock's names: the feature, its settings and flags, its hooks,
 * its socket and its timings. Pure (no `game`, no DOM): the check tool, the
 * model, the HUD and the controller all read this one file, so a name cannot
 * mean one thing in the code that fires it and another in the code that
 * listens. docs/TENSION_CLOCK.md, "Seams", documents every hook below.
 */

/** The suite feature the clock is registered as (a sub-feature of the time engine). */
export const TENSION_FEATURE = "clocks-tension";

/** The payload tag on the suite's one socket channel. */
export const TENSION_SOCKET = "clocks-tension";

/** The two clocks, in the order the HUD's Hour / Day toggle names them: the Hour Clock and the Day Clock (the stored keys keep their first names). */
export const CLOCKS = Object.freeze(["hourly", "daily"]);

/** Sockets on the rim; there are never more than six Tension Dice. */
export const SOCKETS = 6;

/**
 * How bad a Complication is, mildest first (GLOSSARY.md). The last is shown as
 * Severe (Angry's word); its key stays `major`, which world settings and
 * scene flags already store.
 */
export const SEVERITIES = Object.freeze(["trivial", "minor", "moderate", "major"]);

/** How hostile a region is: the column of the Complication table the 2d6 is read on. */
export const HOSTILITIES = Object.freeze(["low", "normal", "high"]);

/** Who rolls a Complication's Severity (`tension.severityRoll`). */
export const SEVERITY_MODES = Object.freeze(["auto", "gm", "player"]);

/** What a roll was: the GM's call, the Clearing, or one die off an empty clock. */
export const ROLL_KINDS = Object.freeze(["risky", "dangerous", "clearing", "single"]);

/** The GM's calls a roll can come from (`call` on a roll payload). */
export const CALLS = Object.freeze(["risky", "dangerous", "clearing"]);

/** World and client settings, every key under the `tension.` prefix. */
export const TN_SETTINGS = Object.freeze({
  state: "tension.state",           // Object (world): the clock, written by the active GM only
  secretRoll: "tension.secretRoll", // Boolean (world): Angry's secret roll (the throw is seen, the faces by the GM)
  chatLine: "tension.chatLine",     // Boolean (world): post one chat line per roll
  severityRoll: "tension.severityRoll", // String (world): who rolls a Complication's Severity (SEVERITY_MODES)
  hostility: "tension.hostility",   // String (world): the default region hostility (HOSTILITIES)
  volume: "tension.volume",         // Number (client): how loud this client plays the clock's sounds (0 = silent)
  kept: "tension.keptFaces"         // Object (client): a GM's kept secret-roll faces, per world (controller.mjs; never a world setting)
});

/** The world's default RollTable for a Severity (String setting, a RollTable UUID). */
export const tableSetting = (severity) => `tension.table.${severity}`;

/** Scene flag keys (under `flags[SUITE_ID]`). */
export const TN_FLAGS = Object.freeze({
  clock: "tension.clock",   // "hourly" | "daily": the scene's default Active Clock
  hidden: "tension.hidden", // Boolean: the GM hid the HUD from players on this scene
  tables: "tension.tables", // Object: per-Severity RollTable UUIDs overriding the world's
  hostility: "tension.hostility" // String: the scene's hostility, overriding the world's (HOSTILITIES)
});

/** The chat line's flag (under `flags[SUITE_ID]`), read by the stream's chat filter. */
export const TN_CHAT_FLAG = "tension";

/**
 * Every hook the clock fires, on every client, as the event plays there.
 * Payloads are documented in docs/TENSION_CLOCK.md ("Seams"); a renderer or a
 * sound set listens here and never reads the store.
 */
export const TENSION_HOOKS = Object.freeze({
  seat: "gluniverse.tension.seat",         // a die seats in a Socket
  roll: "gluniverse.tension.roll",         // dice are thrown (Risky, Dangerous, a Clearing, or one die off an empty clock)
  settled: "gluniverse.tension.settled",   // the thrown dice are at rest (after the renderer's roll resolves)
  cleared: "gluniverse.tension.cleared",   // a clock empties (after its Clearing, or let go)
  takeback: "gluniverse.tension.takeback", // the GM took the last die back
  lock: "gluniverse.tension.lock",         // a combat locked or released the clock on this client
  clock: "gluniverse.tension.clock",       // the Active Clock changed
  pending: "gluniverse.tension.pending",   // a Complication waits for its Severity to be rolled (or stops waiting)
  severity: "gluniverse.tension.severity"  // a Complication's Severity is thrown (2d6 on the hostility's column)
});

/**
 * How long the 2D fallback takes over each beat (ms). Read through the motion
 * tier by the HUD; a 3D renderer keeps its own timeline.
 */
export const TN_TIMING = Object.freeze({
  seat: 320,        // a die arrives in its Socket
  seatGap: 140,     // between two dice seated by one advance
  shuffle: 760,     // the thrown dice tumble before they settle
  shuffleStep: 70,  // how often a tumbling face changes
  hold: 2200,       // the call-out stays up
  pour: 540,         // a seated die's heat floods its stretch, out from the Socket
  drain: 380,        // a Clearing: the heat runs back into the Sockets...
  drainStagger: 55,  // ...the sixth first, round to the first
  faceOut: 200,      // the Active Clock changes: the old face turns out...
  faceIn: 440,       // ...and the new one turns in, overlapping it
  faceDice: 160,     // the seated 3D dice fade out before, and back in after
  severityThrow: 900,   // a Complication's Severity: its two dice tumble this long (the 2D dice; the 3D pair keeps its own second)
  severityLinger: 45000, // its small call-out stays under the HUD this long, so the answer can still be read
  clear: 360,       // the dice lift out after a Clearing
  socketWait: 280   // how long a client waits for the event before drawing a new state as it stands
});

/**
 * The clock's sounds (assets/tension-clock/sounds/, credited in its CREDITS.md).
 * `peak` is where a sound's hit lands inside its file, in seconds: the fill
 * swells for 0.91 s, and it is that moment, not its start, that meets the throw.
 */
export const TN_SOUNDS = Object.freeze({
  seat: Object.freeze({ file: "seat.ogg", peak: 0 }),             // a die seats in its Socket
  seatHeavy: Object.freeze({ file: "seat-heavy.ogg", peak: 0 }),  // the sixth
  fill: Object.freeze({ file: "fill.ogg", peak: 0.91 }),          // the Clearing's swell, ending on the throw
  throw: Object.freeze({ file: "throw.ogg", peak: 0 }),           // six dice across the band
  roll: Object.freeze({ file: "roll.ogg", peak: 0 }),             // Risky, Dangerous, or one die off an empty clock
  one: Object.freeze({ file: "one.ogg", peak: 0 }),               // a 1 came up
  safe: Object.freeze({ file: "safe.ogg", peak: 0 })              // none did
});

/**
 * The sound a Complication's Severity lands with: the ordinary landing sounds,
 * at their ordinary weight. A Trivial one (a non-encounter) lands as a safe
 * roll does; anything worse as a 1 does.
 */
export const severitySound = (severity) => (severity === "trivial" ? "safe" : "one");

/**
 * Where the clock's fixed layers stack on the page. The time HUD sits above
 * Foundry's interface and below its windows (`--z-index-ui` 60, `--z-index-window`
 * 100); the Clearing's band is drawn under the HUD, the 3D dice over it, and the
 * small call-out (a Risky roll's verdict, a Complication's Severity) over the dice.
 */
export const TN_LAYERS = Object.freeze({ under: 69, hud: 70, dice: 71, over: 72 });

/** Seconds in one segment of each clock (Time Passes). Daily goes to the next Watch instead. */
export const STRETCH_SECONDS = 600;
