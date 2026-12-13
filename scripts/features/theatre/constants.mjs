/**
 * Theatre — constants shared by every half of the feature.
 *
 * Pure: no `game`, no `foundry`, no `canvas`, no PIXI. The check tool and the
 * preview page import this under plain Node / a bare browser page.
 *
 * Theatre cuts the scene's own background (docs/adr/0028): a Shot's picture
 * becomes the scene background behind a full-screen transition, and the scene
 * is an ordinary Foundry scene in between: tokens, a free camera, the lot.
 */

export const FEATURE_ID = "theatre";
export const PREFIX = "th.";
export const I18N = "GLTH";

/** World settings (all under SUITE_ID, all prefixed). */
export const SETTINGS = Object.freeze({
  chatOnCut: "th.chatOnCut",       // world  Boolean — post a Shot's title (and a Prepared Hold's line) to chat on a cut (off)
  defaultStyle: "th.defaultStyle", // world  String  — STYLES key a Reel starts with
  defaultFace: "th.defaultFace",   // world  String  — FACES key every Reel uses unless it picks its own
});

/** Scene flag keys (scope SUITE_ID). Dotted keys nest: flags[SUITE_ID].th.shots */
export const FLAGS = Object.freeze({
  enabled: "th.enabled",   // Boolean — Theatre is running on this scene (it has a Reel)
  shots: "th.shots",       // Entry[] (model.mjs), in play order: Shots and Prepared Holds
  folders: "th.folders",   // Folder[] (model.mjs), ordered — entries are grouped and played in this order
  config: "th.config",     // SceneConfig (model.mjs)
  state: "th.state",       // PlayState (model.mjs) — what is on air, Limbo, and the last cue
  restore: "th.restore",   // RestoreData — what Start replaced, so Stop can put it back
});

/** What a Reel entry is. i18n: GLTH.kind.<key> */
export const ENTRY_KINDS = Object.freeze(["shot", "hold"]);

/**
 * Transition styles. i18n: GLTH.style.<key>.name / .hint
 *
 * Every style is two halves around a COVER (timeline.mjs): the out-half covers
 * the screen, the scene's background is swapped under the cover, and the
 * in-half takes the cover away. The cover is film black, the letterbox bars,
 * a still of the outgoing view, or Limbo.
 *
 *   centre  — dip to black and back, centred title with tracking collapse (the default)
 *   chapter — the outgoing view eases back and dissolves; lower-left chapter title
 *   credits — letterbox bars close and reopen; credit-style title in the lower bar
 *   wipe    — a soft vertical edge wipes the outgoing view away; upper-right title
 *   cut     — a near-instant crossfade; centred title
 */
export const STYLES = Object.freeze(["centre", "chapter", "credits", "wipe", "cut"]);
export const DEFAULT_STYLE = "centre";

/**
 * Cue kinds a GM can fire. i18n: GLTH.cue.<key>
 *   shot   — cut to a Shot (from on air or from Limbo; Return is a cut to the Shot that was left)
 *   title  — re-announce the title of the Shot on air
 *   hold   — go to Limbo (on the spot, or a Prepared Hold from the Reel)
 *   line   — change the line written over Limbo (the GM typing live)
 */
export const CUE_KINDS = Object.freeze(["shot", "title", "hold", "line"]);

/**
 * Title typefaces. Every family here is declared in styles/gl-fonts.css and
 * bundled under assets/fonts/ (all OFL). `secondary` is the eyebrow/subtitle
 * voice paired with that title face, and the voice a Limbo line is set in.
 * i18n: GLTH.face.<key>
 */
export const FACES = Object.freeze({
  gsflex: Object.freeze({
    family: "\"Google Sans Flex\", sans-serif", weight: 800, style: "normal", stretch: "100%", track: "-0.025em", upper: true,
    secondary: Object.freeze({ family: "\"Google Sans Flex\", sans-serif", weight: 670, stretch: "100%", style: "normal", track: "0.21em", upper: true }),
  }),
  archivo: Object.freeze({
    family: "\"Archivo\", sans-serif", weight: 800, stretch: "125%", track: "0.02em", upper: true,
    secondary: Object.freeze({ family: "\"Archivo\", sans-serif", weight: 300, stretch: "100%", style: "normal", track: "0.4em", upper: true }),
  }),
  cinzel: Object.freeze({
    family: "\"Cinzel\", serif", weight: 700, stretch: "100%", track: "0.06em", upper: true,
    secondary: Object.freeze({ family: "\"Cormorant Garamond\", serif", weight: 400, stretch: "100%", style: "normal", track: "0.12em", upper: false }),
  }),
  cormorant: Object.freeze({
    family: "\"Cormorant Garamond\", serif", weight: 600, stretch: "100%", track: "0.03em", upper: true,
    secondary: Object.freeze({ family: "\"Cormorant Garamond\", serif", weight: 300, stretch: "100%", style: "normal", track: "0.1em", upper: false }),
  }),
  oxanium: Object.freeze({
    family: "\"Oxanium\", sans-serif", weight: 700, stretch: "100%", track: "0.04em", upper: true,
    secondary: Object.freeze({ family: "\"Oxanium\", sans-serif", weight: 300, stretch: "100%", style: "normal", track: "0.4em", upper: true }),
  }),
});
export const FACE_KEYS = Object.freeze(Object.keys(FACES));
export const DEFAULT_FACE = "gsflex";

/**
 * Timing constants (ms, at motion scale 1). The ONLY place a Theatre duration
 * outside a transition's own beats (timeline.mjs) is written; everything else
 * multiplies these by the motion scale.
 */
export const TIMING = Object.freeze({
  hold: 4000,          // default title hold, after the title finishes arriving
  holdMin: 1000,
  holdMax: 20000,
  cueLead: 300,        // a cue is stamped this far in the future so every client starts together
  lateGrace: 1500,     // a client that receives a cue later than this after its start settles instead of playing
  tagDelay: 1000,      // corner tag appears this long after the title leaves
  lineIn: 1600,        // a Limbo line eases in over this long once Limbo has settled
  lineCross: 900,      // a changed Limbo line crossfades over this long
  limboIn: 900,        // Limbo fades up under a cover that is not black (stage up, no still)
});

/**
 * How long a client waits for a cut's background before revealing anyway (ms,
 * real time — a network and redraw wait, not a motion beat, so never
 * motion-scaled). The reveal also waits for this client's canvas to redraw.
 */
export const LOAD_TIMEOUT = 6000;

/** Video extensions a Shot may use (muted, looping). */
export const VIDEO_RE = /\.(webm|mp4|m4v|ogv)(\?.*)?$/i;

/**
 * How a Shot is laid out on its scene. Every picture keeps its own shape but is
 * scaled to cover about `area` world units, so tokens and the grid read the same
 * in every Shot whatever the file's pixel size (docs/adr/0028).
 */
export const LAYOUT = Object.freeze({
  area: 3840 * 2160,
  padding: 0.25,       // Foundry's own default: the Surround shows round the picture
  minSide: 400,        // a sliver of a picture still lays out as something a token fits on
});

/**
 * The Surround: near-black that carries the picture's hue. OKLab lightness is
 * pinned (it reads as black), the hue is kept at a fraction of its chroma.
 */
export const SURROUND = Object.freeze({
  lightness: 0.16,
  chroma: 0.35,
  fallback: "#0b0c0f",
  thumb: 32,           // the picture is averaged from a thumb × thumb draw
});

/**
 * Limbo: the living dark a Hold rests in. Its glow carries the hue of the Shot
 * that was left; with no hue it falls back to steel. Periods are seconds and
 * whole-number multiples of one base loop, so nothing in it ever visibly
 * restarts (overlay/cover.mjs).
 */
export const LIMBO = Object.freeze({
  fallbackHue: "#6f7a8a",
  glow: 0.34,          // the smoke's peak alpha in the Shot's hue
  loop: 24,            // seconds: every drift period is a whole multiple of this
  drift: Object.freeze([3, 4, 5]),   // each smoke bank's period, in loops
  grainFps: 12,
  grain: 0.07,
});
