/**
 * Cutscene — constants shared by every half of the feature.
 *
 * Pure: no `game`, `foundry`, `canvas` or PIXI. The check tool and the preview
 * page import this under plain Node / a bare browser page.
 *
 * A Cutscene plays OVER the scene and never touches it (docs/adr/0031): a
 * full-screen overlay of pictures shown to an Audience, then taken away with
 * tokens, the background, the camera and Stage exactly as they were. Pictures
 * only: no captions, no camera moves (the owner, 2026-12-08).
 */

export const FEATURE_ID = "cutscene";
export const PREFIX = "cut.";
export const I18N = "GLCUT";

/** Settings (all under SUITE_ID, all prefixed). */
export const SETTINGS = Object.freeze({
  library: "cut.library",   // world  Array  — the Cutscene library (model.mjs normaliseLibrary)
  window: "cut.window",     // client Object — the builder's last position and selection
});

/** Hook fired (Hooks.callAll) whenever the library setting changes. */
export const HOOK_LIBRARY = "gluniverse.cutscene.library";
/** Hook fired whenever this client's Run changes (started, stepped, acked, ended). */
export const HOOK_RUN = "gluniverse.cutscene.run";

/** Socket message types (payload `t`). */
export const MSG = Object.freeze({
  run: "run",     // a Run starts (or is re-sent to one client): { run, index, at }
  step: "step",   // the GM moved to a panel: { runId, index, at }
  end: "end",     // the Run ends: { runId } or { all: true } (the panic button)
  ask: "ask",     // a client that just loaded asks whether it is in a Run
  ack: "ack",     // an audience client has the Run: { runId, loaded }
});

/**
 * Timing (ms at motion scale 1). The ONLY place a Cutscene duration is written;
 * the player multiplies these by the motion scale.
 */
export const TIMING = Object.freeze({
  lead: 800,             // a Run or step is stamped this far ahead so every client starts together
  decodeCap: 4000,       // the first wipe waits for panel 1 to decode, at most this long
  barsIn: 240,           // the top bar slams in…
  barsStagger: 40,       // …the bottom one this much later
  blackBeat: 80,         // film black holds this long before the first reveal
  wipeOpen: 520,         // the 115° slab wipe that reveals the first panel
  wipeStep: 400,         // the same wipe between panels
  wipeClose: 400,        // the same wipe taking the picture away to the live scene
  barsOut: 240,
});

/** The slab wipe's geometry, as fractions of the frame width. */
export const WIPE = Object.freeze({
  slant: 115,            // degrees: the brand's cut
  paper: 0.05,           // the leading paper slab's width
  black: 0.12,           // the film-black slab that follows it
});

/** The scope frame: the picture is shown at this aspect between film-black bars. */
export const SCOPE = Object.freeze({ aspect: 2.39, minBar: 0.07 });

/** Safety nets (ms, real time: never motion-scaled). */
export const SAFETY = Object.freeze({
  noGmGrace: 20000,      // an audience client ends its overlay when no truth GM has been online this long
  noGmPoll: 5000,
  persistMaxAge: 4 * 60 * 60 * 1000, // a Run kept across a GM reload is dropped after this
  revealLinger: 12000,   // the Monitor keeps its Reveal buttons this long after a Run ends
});

/** Panel lengths the builder offers as one press (seconds). 0 is Hold. */
export const LENGTHS = Object.freeze([0, 4, 6, 8, 12]);
export const SECONDS_MAX = 120;

/** Video extensions a panel may use (muted, looping). */
export const VIDEO_RE = /\.(webm|mp4|m4v|ogv)(\?.*)?$/i;

/** The sessionStorage key the Run's owner keeps it under across a reload. */
export const PERSIST_KEY = "gluniverse.cutscene.run";
