/**
 * GLUniverse Suite — resource bars: the fragment shader.
 *
 * One quad per bar, everything computed per-pixel: the recessed well, the
 * health liquid, the chip trail, the temp-HP overlay, the segment ticks, the
 * low-health breath, the change wave, the impact and its debris, and the
 * chamfered ink-and-steel frame. Doing it in a shader rather than in
 * PIXI.Graphics is what makes "shading" and "animates every frame" cheap
 * instead of a per-token retessellation.
 *
 * ── Three liquids, one program each ──
 *
 * The primary bar is filled with one of three stylised liquids — ink, mercury
 * or lava — chosen by the world setting `rb.liquid`. Each is a separate
 * *program*, string-assembled from the shared frame below and that liquid's
 * own chunk, so a bar only ever pays for the material it draws: a shader that
 * carried all three behind a uniform switch would still be compiled, linked and
 * (on some drivers) evaluated as all three. `fragmentShader(liquid)` is the only
 * way a program is built, and `tools/resource-bar-check.mjs` checks every
 * variant rather than the default one.
 *
 * Two rules hold for every liquid, and both are pinned:
 *
 *   - **The edge is a straight vertical line at the value**, one device pixel of
 *     antialiasing wide. Nothing inside the liquid — its flow, its bloodied look,
 *     its surge after a change — may move or bend it; the liquid moves *behind*
 *     a sharp edge.
 *   - **The liquid is never darker than its ramp colour.** Every liquid chunk
 *     shades `base` through `rbShade` inside its own LIQUID_SHADE range (never
 *     below LIQUID_FLOOR) and otherwise only lightens (`rbLighten`), moves
 *     towards (`rbSoften`) or away from (`rbSaturate`) an equal-luma grey —
 *     plus, in lava alone, one bounded amber lean (`rbWarm`, LAVA_WARMTH) whose
 *     worst loss is budgeted against the floor. No black, no INK, no
 *     darkening gradient. The trough, the dividers and the guard-break seams are
 *     not the liquid and keep their dark.
 *   - **Its brightest light is a lighter tint of it, never white.** At rest no
 *     channel of any liquid reaches 1.0 and its peaks keep the liquid's hue:
 *     every peak magnitude is a named constant (LIQUID_PEAK, HEAD_GLOW) and the
 *     head glow is screened on rather than added. Waves, impacts, the heal
 *     flash and the temp-HP edge are moments, and stay bright.
 *
 * The rails and the shield rail keep a flat plate: a secondary resource is not
 * health, and giving it the same liquid would say it is.
 *
 * ── A note on units, because it is the one genuinely subtle thing here ──
 *
 * `core/glsl.mjs`'s prelude measures everything against `uTexel`, one device
 * pixel expressed in UV units — and UV units are relative to the quad's
 * *width*. That works for the token overlay, whose quads are square. A resource
 * bar is not: it is routinely 8:1, so 0.02 "UV units" is a hairline across the
 * bar and a fifth of its height. Feeding the prelude's helpers a y-distance
 * would clamp it against the wrong pixel size and either blur a crisp edge or
 * leave a crawling one.
 *
 * So this shader works in `p` — an isotropic space where one unit is the bar's
 * height, x scaled by `uAspect` — and restates the prelude's *policy* (its
 * GL_BAND / GL_EDGE / GL_FADE thresholds, imported, not re-guessed) in that
 * space via `px`, one device pixel in p units.
 *
 * As in the prelude, `uTexel = 0` leaves every clamp inert: a missing uniform
 * degrades to the unfiltered look rather than to a blank quad.
 */

import { PRECISION, SCALE_PRELUDE, VERTEX_SHADER } from "../../core/glsl.mjs";
import {
  FX_GLSL_BREAK_FIELD, FX_GLSL_BREAK_PULSE, FX_GLSL_DYING_FIELD, FX_GLSL_DYING_NOISE, FX_GLSL_NOISE,
} from "../../core/fx-glsl.mjs";
import { hexToRgbFloat, INK_SIGNAL } from "../../core/theme.mjs";

/* Re-exported so this module stays the single import site for everything the
   feature compiles, as it was when it owned the constant. */
export { VERTEX_SHADER, PRECISION };


/** A standalone vertex shader for the preview harness (no PIXI matrices). */
export const PREVIEW_VERTEX_SHADER = `
attribute vec2 aVertexPosition;
attribute vec2 aUvs;
varying vec2 vTextureCoord;
void main(void) {
  vTextureCoord = aUvs;
  gl_Position = vec4(aVertexPosition, 0.0, 1.0);
}`;

/**
 * Every uniform this shader declares, with its GLSL type. `tools/resource-bar-check.mjs`
 * cross-checks this list against every liquid's GLSL and against the JS that
 * supplies them: a uniform declared and never set is a silent no-op, and one set
 * and never declared is a silent typo.
 */
export const UNIFORMS = Object.freeze({
  uTime: "float",     // seconds on the idle loop (see IDLE_LOOP_S)
  uTexel: "float",    // one device pixel in UV units (prelude contract; 0 = inert)
  uAspect: "float",   // quad width / height, in the same units

  uFrac: "float",     // current value, 0..1
  uGhost: "float",    // chip-trail head; > uFrac while draining, < uFrac while healing
  uBloom: "float",    // heal bloom at the leading edge, 0..1
  uFlash: "float",    // impact flash, 0..1
  uLow: "float",      // low-health state, 0..1
  uTemp: "float",     // temp HP as a fraction of max, 0 = none
  uCracked: "float",  // shield break, 0..1 (role 2)
  uHit: "float",      // impact envelope, 1 at the frame of the hit decaying to 0
  uHitX: "float",     // where the hit landed, as a fraction along the bar
  uHeal: "float",     // 1 while the impact envelope is a heal rather than a hit
  uSpark: "float",    // debris intensity, 0 once shed under load
  uChip: "float",     // how fresh the chip trail is, 1 = just cut and white-hot
  uWave: "float",     // change-sweep amplitude, 0..1
  uWaveX: "float",    // the sweep front's position, as a fraction along the bar
  uReadout: "float",  // right-hand number bed width in bar heights, 0 behind the visibility gate
  uSeg: "float",      // divisions across the fill, 0 = one continuous plate
  uSegW: "float",     // the gap between two plates, in bar heights (world-sized: it scales with zoom)
  uRole: "float",     // 0 hero bar, 1 secondary rail, 2 shield rail
  uFade: "float",     // overall opacity while a bar fades out, 1 at rest

  uFlow: "float",     // the liquid's own animated layer, 1 on, 0 once shed under load
  uSurge: "float",    // the surge through the liquid after a change, -1..1; texture and light only, never the edge

  uBreak: "float",     // guard-break fracture, 0..1 (0 = intact); hero row only
  uBreakT: "float",    // seconds since the fracture landed — the shatter's own clock
  uBreakX: "float",    // where it nucleated, as a fraction along the bar
  uBreakFlow: "float", // the energy flowing along the seams, 0 once shed under load
  uSeed: "float",      // per-token seed, so two broken creatures shatter differently

  uCeil: "float",      // Trauma's recoverable ceiling as a share of the bar, 1 = none; hero row only
  uWound: "float",     // the hatch over the sealed span at Trauma 3+, 0..1

  uDying: "float",      // PF2e dying gauge's hold on the primary bar, 0..1 (0 = hit points); hero row only
  uDyingT: "float",     // the veins' and the heartbeat's clock, seconds, wrapping at the idle loop
  uDyingSlots: "float", // the gauge's slots: dying max + doomed
  uDyingDead: "float",  // how many of them, at the right end, doomed has taken
  uDyingLevel: "float", // heartbeat rate index into DYING_BEATS, fractional while it crossfades
  uDyingPulse: "float", // heartbeat strength, 0 once dead
  uTickerTex: "sampler2D", // the dying ticker's strip — one repetition, wrapping (ticker.mjs)
  uTickerAspect: "float",  // that strip's own width over its height, before the power-of-two stretch
  uTickerX: "float",       // how far the text has run, in bar heights, inside one repetition
  uTickerIn: "float",      // how far the text has entered from the right, in bar heights
  uTickerStill: "float",   // 1 at motion "none": a single repetition, parked with its lettering centred

  uDead: "float",          // the flatline: 0 alive, 1 dead; hero row only
  uDeadTex: "sampler2D",   // DEAD, one run (ticker.mjs)
  uDeadAspect: "float",    // that strip's own width over its height

  uRamp: "vec3[4]",   // health ramp in OKLab, empty → full
  uTempCol: "vec3",   // temp-HP overlay colour, sRGB 0..1
  uShieldCol: "vec3", // shield rail colour, sRGB 0..1
  uRailCol: "vec3",   // secondary-rail colour, sRGB 0..1 (the suite accent)
  uBreakAmber: "vec3",// fracture seam gold, sRGB 0..1
  uBreakHot: "vec3",  // fracture core gold, sRGB 0..1
  uDyingCol: "vec3",  // --gl-orchid, sRGB 0..1
  uDyingHot: "vec3",  // --gl-orchid-hot, sRGB 0..1
  uSteel: "vec3",     // --gl-is-steel, sRGB 0..1: the flatline, DEAD and a dead bar's frame
  uSealCol: "vec3",   // the seam's and the wound hatch's tone, sRGB 0..1 (ramp.mjs SEAL_TONES)
});

/** Frame shape and the numeric run's safe inset, in bar-height units.
 * BODY_INSET is zero so the visible frame spans exactly the token width. */
export const CUT = 0.42;
export const BODY_INSET = 0.0;
export const READOUT_INSET = 0.12;

/**
 * The readout's run, in bar heights: the value, then the slash and the max on
 * its baseline, each with the share of the ink it keeps. The value is the
 * reading and is set at instrument size, most of the bar's height; the max is
 * context and steps well down and back. host.mjs lays the run from this, and
 * the preview and the check read the same object.
 */
export const READOUT_RUN = Object.freeze({
  mid: 0.50,
  delta: 0.50,
  value: 0.56,
  slash: 0.29, slashDim: 0.70,
  max: 0.30, maxDim: 0.8,
  maxHeight: 0.68,
  // The bed holds a full reading throughout a count, even crossing 100 to 99.
  // Its slope clears the widest digit. A larger scale is already height-capped
  // in the atlas, so the bed stops growing at the same time as the run.
  bedEnd: 0.49, bedPerDigit: 0.51,
});

/**
 * The shield ribs' pitch, in bar heights.
 *
 * Named and generous because the number is a legibility floor rather than a
 * taste: on a 128px grid the bar is 19px tall, which puts a 0.44 cell at about
 * 8px, and that is the smallest a repeating pattern can be and still read as one
 * rather than as grain over the value the player came to take. This replaced two
 * crossed families at 0.185, whose cells were three pixels across before the
 * crossing halved them again.
 */
export const SHIELD_PITCH = 0.44;

/**
 * How much of the chroma the straight OKLab line loses between two ramp stops
 * `rampAt()` puts back: 0 is the plain line, 1 holds the stops' interpolated
 * chroma exactly. Short of 1 because the full hold lifts the brightest liquids'
 * resting peaks past 1.0 in a channel, which the ceiling forbids; this much is
 * enough to keep the amber-to-green step out of olive. `resource-bar-check`
 * evaluates the ramp at this value.
 */
export const RAMP_CHROMA_HOLD = 0.6;

/**
 * The guard-break fracture's two shape parameters, in the units
 * `core/fx-glsl.mjs`'s field takes them: how many shards, and how far they
 * spread. Both are 1.0 for the square-ish quads that field was written for and
 * neither can be 1.0 here, which is the whole reason it takes them.
 *
 * BREAK_DENSE scales the shard count. The cells are round and this shader's
 * space is one unit per *bar height*, so a bar height is what sets their size:
 * 0.30 puts a cell at about a fifth of one, which is ~4 device pixels on the
 * 19px reference bar. At the field's own 1.0 they would be a pixel across —
 * mathematically the same fracture, and grain.
 *
 * BREAK_REACH is how far the crack travels from the impact, as a fraction of the
 * bar's *length* rather than as a constant. A constant is most of a stubby rail
 * and a tenth of a wide hero bar, so the fracture would die a tenth of the way
 * along exactly the bars with the room to show it — the same trap the wave's
 * ramp length documents. It also sets the pitch of the energy flowing along the
 * seams, which is measured against this distance: a longer reach makes that flow
 * *coarser*, which is the direction that survives a small bar.
 */
export const BREAK_DENSE = 0.30;
export const BREAK_REACH = 1.80;

/**
 * The crack line's own weight, in the field's edge units.
 *
 * It is not the thing that keeps the seams visible — the field floors its own
 * antialiasing at a device pixel, and on any bar at playable size that floor is
 * what wins. This only decides how heavy the fracture looks once you have zoomed
 * far enough in for the floor to stop mattering. The initiative overlay uses
 * 0.08 on a token quad and etched-chat 0.05 on a card; a bar is read at a
 * fraction of either size, so it takes the heaviest of the three.
 */
export const BREAK_THICK = 0.14;

/** The three liquids, in the order the setting offers them. */
export const LIQUIDS = Object.freeze(["ink", "mercury", "lava"]);
export const DEFAULT_LIQUID = "ink";

/**
 * The length of the idle loop, in seconds. `anim.mjs` wraps the shader clock
 * here (TIMING.idleLoopMs), and every moving term in every liquid is written as
 * a whole number of cycles of it — through `rbPhase(k)` for an angle and
 * `rbDrift(k, period)` for a translation of periodic noise — so the wrap lands
 * on the same frame it left and a bar nobody is watching does not step once a
 * minute. `resource-bar-check` pins both halves.
 */
export const IDLE_LOOP_S = 64;

/**
 * The dimmest a liquid pixel may be, as a fraction of its ramp colour.
 *
 * A liquid that dips below the colour the ramp hands it stops reading as the
 * health colour and starts reading as a darker, different one — and dark bands
 * inside a fill are exactly what "lines and hard shading" looked like. So the
 * only multiplication any liquid applies to `base` is `rbShade`, inside its own
 * range below, whose low end is at or above this floor; everything else a liquid
 * does can only lighten or keep luminance. `resource-bar-check` evaluates the
 * helpers and the ranges numerically and refuses anything in a liquid chunk that
 * could darken.
 *
 * The range has a ceiling as well as a floor. Lightening is allowed, but only to
 * a lighter tint of the liquid (LIQUID_PEAK), and the top of each shade range
 * stays at the ramp colour itself: a ramp colour is already near 1.0 in its
 * strongest channel, so a shade above it clips that channel at rest.
 */
export const LIQUID_FLOOR = 0.8;

/** Each liquid's `rbShade` range, [low, high], as multiples of its ramp colour. */
export const LIQUID_SHADE = Object.freeze({
  ink: Object.freeze([0.84, 1.00]),
  mercury: Object.freeze([0.90, 1.00]),
  lava: Object.freeze([0.92, 1.00]),
});

/**
 * How much of its internal variation the lava gives up while the guard is broken.
 *
 * The lava is bright, soft, continuous glow, and the guard break is sharp gold
 * light in cracks — laid over a lively lava at full strength the fracture reads
 * as one more bright wobble among many. So under a break the lava *calms*: its
 * convection flattens towards an even glow and its hot highlights ease off, and
 * the sharp gold is the only structure left on the bar. It never darkens to do
 * it; the floor holds.
 */
export const LAVA_BREAK_CALM = 0.6;

/**
 * How far the lava leans amber, through `rbWarm`, 0..1.
 *
 * This deliberately biases the health colour. At token size ink and lava were
 * both a saturated fill in the same hue and could not be told apart; warmth is
 * what makes lava lava. It is bounded so the reading survives: green lava is a
 * warm, yellow-leaning green rather than orange, blue lava (the colour-blind-safe
 * ramp) is a warmer blue, and red stays danger red — `rbWarm` lifts red into its
 * headroom and only eases green and blue, so it can never pull a hue across the
 * ramp. It is the one colour step in any liquid allowed to cost luminance, at
 * most `1 - 0.3 × LAVA_WARMTH`, and `resource-bar-check` pins that the lava's
 * shade floor times that factor stays at or above LIQUID_FLOOR.
 */
export const LAVA_WARMTH = 0.35;

/**
 * The dying heartbeat's rates, in beats per idle loop (64s): dying 1, 2, 3, and
 * 4 or more — 60, 75, 90 and 120 beats a minute. Whole numbers, so the heartbeat
 * lands on the frame it left when its clock wraps; rising, so it quickens as the
 * creature gets closer to death. The model crossfades between their indices
 * (`uDyingLevel`), and each rate is written into the GLSL as its own literal,
 * which `resource-bar-check` pins against this table.
 */
export const DYING_BEATS = Object.freeze([64, 80, 96, 128]);

/**
 * The veins' scale on a bar, as a multiplier on the bar's own p space before it
 * reaches `gluDyingField`. The field was written for card and token quads,
 * where uv runs 0..1 across the whole face; on a bar p runs a bar height per
 * unit, so at 1.0 its finest ridges land about a device pixel apart on the 19px
 * reference bar — the same fracture-is-grain trap BREAK_DENSE documents.
 */
export const DYING_DENSE = 0.42;

/**
 * How much deeper and more saturated than `--gl-orchid` the gauge's liquid is,
 * 0..1. The token is a pastel, and the liquid then goes through bloodied's calm,
 * which pales it further; at token size the result was a near-white bar that read
 * as full health. The deeper tone is derived from the palette colour itself
 * (orchid multiplied towards orchid squared) rather than from a second hex.
 */
export const DYING_DEPTH = 0.45;

/**
 * How far the poured liquid is pushed away from grey while dying, through
 * `rbSaturate` — same luma, so it restores the orchid bloodied's calm took out
 * without making anything darker.
 */
export const DYING_SAT = 0.55;

/**
 * How far the veins' two warp offsets swing, in field units. The initiative
 * tracker slides them linearly; a bar's clock wraps, so here they go round
 * closed orbits a whole number of times per loop, at about the same speed.
 */
export const DYING_ORBIT = 0.30;

/**
 * How bright a dying gauge's veins and heartbeat get over the liquid — the
 * gauge's LIQUID_PEAK. Each lightens the liquid towards a tint between the
 * gauge's own deepened orchid and `--gl-orchid-hot`, and never adds light.
 *
 * The hot orchid is itself a near-white. Lightening the vein cores all the way
 * to it and then adding a tenth of it on top reached past 1.0 in two channels:
 * a white vein on every dying bar, which the bloom then lit. And the heartbeat
 * loops for as long as the creature is dying, so the top of a beat is part of
 * the resting look, not a moment — it is held to the same rule.
 *
 *   vein / veinTint   how far a vein's core lightens, and how far its target
 *                     sits from the gauge's orchid towards the hot orchid
 *   beat / beatTint   the same for the heartbeat
 *   rim / rimTint     the same for the lit rim round each ticker letter cut into
 *                     the liquid — it runs for as long as the creature is dying,
 *                     so it is resting light too
 *
 * `resource-bar-check` evaluates every liquid's brightest dying pixel from
 * these, and pins the statements that read them.
 */
export const DYING_PEAK = Object.freeze({ vein: 0.85, veinTint: 0.60, beat: 0.45, beatTint: 0.40, rim: 0.70, rimTint: 0.60 });

/**
 * The dying ticker's text band, in bar heights: the strip's full height is mapped
 * onto this much of the bar, centred. It is the fill's own height (a bar body of
 * 0.8 less the stroke and the lip on both sides), so the lettering uses
 * all of the liquid and none of the frame.
 */
export const TICKER_BAND = 0.64;

/** DEAD's band, in bar heights — a touch taller than the ticker's: it is read once, from across the table. */
export const DEAD_BAND = 0.66;

/**
 * How far the flatline's gap reaches past DEAD on either side, in bar heights —
 * the line stops short of the letters rather than running into them.
 */
export const DEAD_GAP = 0.10;

/**
 * The flatline's beats, as fractions of `uDead` — the model runs it 0 → 1 over
 * TIMING.deadInMs while the fill drains over TIMING.deadDrainMs, which ends just
 * before the line starts:
 *
 *   lineFrom → lineTo   the steel line draws across the empty trough, left to right
 *   textFrom → textTo   DEAD comes up, overlapping the end of the line
 */
export const DEAD_PHASES = Object.freeze({ lineFrom: 0.42, lineTo: 0.78, textFrom: 0.70, textTo: 0.95 });

/**
 * The doomed zone's hatch pitch, in bar heights: world-sized, so it scales with
 * zoom like the dividers, and floored in device pixels in the shader so it can
 * never close up into a flat plate. The hatch lines themselves are hairlines,
 * sized in device pixels alone.
 */
export const DYING_HATCH = 0.22;

/**
 * The sealed span above Trauma's recoverable ceiling (`uCeil`).
 *
 *   shut   uCeil at or above this draws no seal: a bar with no ceiling is 1
 *   plate  how far the sealed plate is lifted from ink-0 towards the frame's
 *          ink-6: flat and dark, but not the empty well, which is a reading
 *   tint   how much of the tone the plate takes, so it is never the well's grey
 *   rest   the hatch at rest, towards the suite's steel: the plate is always
 *          hatched, which is what tells it from Hit Points merely lost
 *   hatch  the same hatch lit in the tone at Trauma 3+ (the wounded look)
 *   seam   the line at the ceiling, in the tone, as a share of full strength
 *   seamPx its width in device pixels
 *
 * The seam and the hatch lines are sized in device pixels alone; the hatch's
 * pitch is the doomed zone's (DYING_HATCH), world-sized and floored. The seal
 * must read at a glance on a bar with no dividers and still sit under the
 * liquid: it has no light of its own until the wound lights it.
 */
export const SEAL = Object.freeze({ shut: 0.9995, plate: 0.52, tint: 0.24, rest: 0.5, hatch: 0.72, seam: 0.95, seamPx: 2 });

/**
 * How bright each liquid's peaks get — its plumes, its sheen, its pools — as
 * named numbers rather than literals in the GLSL.
 *
 * A peak is a lighter **tint** of the liquid, never white. The ramp colours
 * already sit at about 0.97–0.99 in their strongest channel (every stop but the
 * green has a channel at 1.0), so a peak drawn three-quarters of the way to
 * white, or a saturation step on an already-bright pixel, clips: at token size a
 * clipped peak is a white one, and the bloom pass then lights it.
 *
 *   ink.plume         how far towards white the plumes reach
 *   ink.saturate      the body's saturation, eased off where the field brightens
 *   mercury.sheen     how far towards white the sheen reaches; metal is allowed
 *                     a little more than the other two
 *   lava.pool         how far the pools lean towards their gold, never past 1.0
 *   lava.saturate     lava's saturation, hale and bloodied, eased off where it
 *   lava.saturateBloodied  is hottest
 *
 * `resource-bar-check` evaluates every liquid's brightest resting pixel from
 * these, and pins each GLSL statement that reads them.
 */
export const LIQUID_PEAK = Object.freeze({
  ink: Object.freeze({ plume: 0.50, saturate: 0.45 }),
  mercury: Object.freeze({ sheen: 0.60 }),
  lava: Object.freeze({ pool: 0.60, saturate: 0.35, saturateBloodied: 0.25 }),
});

/**
 * The glow on the liquid just behind its leading edge.
 *
 * At rest it is a tint of the liquid (`tint` of the way to white) **screened**
 * on at `rest`: it lightens towards that tint by the headroom left in each
 * channel, so it can never reach 1.0 however bright the liquid under it already
 * is. Added outright, it put a 60%-white on top of the brightest part of every
 * fill and clipped it to pure white. A heal bloom still swells it — towards
 * white by `tintBloom` and as added light past 1.0 by `bloom` — because that is
 * a moment, and the bloom pass is meant to find it.
 */
export const HEAD_GLOW = Object.freeze({ tint: 0.25, tintBloom: 0.70, rest: 0.40, bloom: 1.25 });

/**
 * How pale a liquid's *body* is — the colour most of the bar is, away from its
 * peaks — where that is a tuning knob rather than a fixed idiom.
 *
 * Mercury is the one that needs it. Its body is the health colour silvered a
 * little and lifted towards a pale cool or warm pearl, and bloodied it softens
 * towards grey and lifts towards a milk. At the numbers it first shipped with,
 * that was a near-white bar at token size at every health — pale mint, pale
 * sage, cream, pale peach, pale salmon — so the metal read as white liquid and
 * the ramp stopped carrying the reading. Bloodied is still paler and gentler
 * than hale (the rule every liquid keeps); it is paler *yellow*, not cream.
 *
 *   mercury.soften          how far the hale body moves towards an equal-luma grey
 *   mercury.softenBloodied  …and the bloodied body
 *   mercury.pearlTint       how far the pearl tints sit from the health colour
 *                           towards their cool and warm silvers
 *   mercury.pearl           how far the body lifts towards them
 *   mercury.milk            how far the bloodied body lifts towards a pale tint
 *
 * `resource-bar-check` evaluates the body at the median of every field and holds
 * it to a saturation floor, hale and bloodied, and pins each statement reading
 * these the same way as LIQUID_PEAK.
 */
export const LIQUID_BODY = Object.freeze({
  mercury: Object.freeze({ soften: 0.08, softenBloodied: 0.30, pearlTint: 0.25, pearl: 0.25, milk: 0.20 }),
});

const f4 = (n) => n.toFixed(4);
/* A palette hex as a GLSL vec3, so the chrome's inks are generated from the
   mirror in core/theme.mjs rather than restated as floats. */
const v3 = (hex) => "vec3(" + hexToRgbFloat(hex).map(f4).join(", ") + ")";

/* The heartbeat at every level, crossfaded by uDyingLevel: one dyBeat per rate
   in DYING_BEATS, each weighted by how close the level index is to it. */
const DYING_HEART = DYING_BEATS
  .map((k, i) => `dyBeat(${k.toFixed(1)}) * max(0.0, 1.0 - abs(lv - ${i.toFixed(1)}))`)
  .join("\n             + ");
const shadeConsts = (liquid) =>
  `const float SHADE_LO = ${f4(LIQUID_SHADE[liquid][0])};\nconst float SHADE_HI = ${f4(LIQUID_SHADE[liquid][1])};\n`;
/* Every tuned magnitude as a named GLSL const — LIQUID_PEAK.lava.saturateBloodied
   is LAVA_SATURATE_BLOODIED, LIQUID_BODY.mercury.pearl is MERCURY_PEARL,
   HEAD_GLOW.rest is HEAD_REST, DYING_PEAK.veinTint is DYING_PEAK_VEIN_TINT — so a
   statement reads the name and resource-bar-check can hold the name to the
   export. A liquid's peaks, body and head glow go into its own chunk; the dying
   peaks are the shared frame's. */
const constName = (s) => s.replace(/[A-Z]/g, (c) => "_" + c).toUpperCase();
const dyingPeakConsts = Object.entries(DYING_PEAK)
  .map(([k, v]) => `const float ${constName("dying_peak_" + k)} = ${f4(v)};\n`).join("");
const tuningConsts = (liquid) =>
  [...Object.entries(LIQUID_PEAK[liquid]).map(([k, v]) => [liquid + "_" + k, v]),
   ...Object.entries(LIQUID_BODY[liquid] ?? {}).map(([k, v]) => [liquid + "_" + k, v]),
   ...Object.entries(HEAD_GLOW).map(([k, v]) => ["head_" + k, v])]
    .map(([k, v]) => `const float ${constName(k)} = ${f4(v)};\n`).join("");

/* ── The shared frame ───────────────────────────────────────────────────── */

const HEAD = PRECISION + SCALE_PRELUDE + `
const float CUT = ` + f4(CUT) + `;
const float BODY_INSET = ` + f4(BODY_INSET) + `;
const float SHIELD_PITCH = ` + f4(SHIELD_PITCH) + `;
const float RAMP_CHROMA_HOLD = ` + f4(RAMP_CHROMA_HOLD) + `;
const float BREAK_DENSE = ` + f4(BREAK_DENSE) + `;
const float BREAK_REACH = ` + f4(BREAK_REACH) + `;
const float BREAK_THICK = ` + f4(BREAK_THICK) + `;
const float LAVA_BREAK_CALM = ` + f4(LAVA_BREAK_CALM) + `;
const float LAVA_WARMTH = ` + f4(LAVA_WARMTH) + `;
const float DYING_DENSE = ` + f4(DYING_DENSE) + `;
const float DYING_ORBIT = ` + f4(DYING_ORBIT) + `;
const float DYING_DEPTH = ` + f4(DYING_DEPTH) + `;
const float DYING_SAT = ` + f4(DYING_SAT) + `;
const float DYING_HATCH = ` + f4(DYING_HATCH) + `;
const float SEAL_SHUT = ` + f4(SEAL.shut) + `;
const float SEAL_PLATE = ` + f4(SEAL.plate) + `;
const float SEAL_TINT = ` + f4(SEAL.tint) + `;
const float SEAL_REST = ` + f4(SEAL.rest) + `;
const float SEAL_SEAM = ` + f4(SEAL.seam) + `;
const float SEAL_SEAM_PX = ` + f4(SEAL.seamPx) + `;
const float SEAL_HATCH = ` + f4(SEAL.hatch) + `;
const float TICKER_BAND = ` + f4(TICKER_BAND) + `;
const float DEAD_BAND = ` + f4(DEAD_BAND) + `;
const float DEAD_GAP = ` + f4(DEAD_GAP) + `;
const float DEAD_LINE_FROM = ` + f4(DEAD_PHASES.lineFrom) + `;
const float DEAD_LINE_TO = ` + f4(DEAD_PHASES.lineTo) + `;
const float DEAD_TEXT_FROM = ` + f4(DEAD_PHASES.textFrom) + `;
const float DEAD_TEXT_TO = ` + f4(DEAD_PHASES.textTo) + `;
` + dyingPeakConsts + `const float LOOP_W =` + (Math.PI * 2 / IDLE_LOOP_S).toFixed(10) + `;` + `
varying vec2 vTextureCoord;

uniform float uTime;
uniform float uAspect;
uniform float uFrac;
uniform float uGhost;
uniform float uBloom;
uniform float uFlash;
uniform float uLow;
uniform float uTemp;
uniform float uCracked;
uniform float uHit;
uniform float uHitX;
uniform float uHeal;
uniform float uSpark;
uniform float uChip;
uniform float uWave;
uniform float uWaveX;
uniform float uSeg;
uniform float uSegW;
uniform float uReadout;
uniform float uRole;
uniform float uFade;
uniform float uFlow;
uniform float uSurge;
uniform float uBreak;
uniform float uBreakT;
uniform float uBreakX;
uniform float uBreakFlow;
uniform float uSeed;
uniform float uCeil;
uniform float uWound;
uniform float uDying;
uniform float uDyingT;
uniform float uDyingSlots;
uniform float uDyingDead;
uniform float uDyingLevel;
uniform float uDyingPulse;
uniform sampler2D uTickerTex;
uniform float uTickerAspect;
uniform float uTickerX;
uniform float uTickerIn;
uniform float uTickerStill;
uniform float uDead;
uniform sampler2D uDeadTex;
uniform float uDeadAspect;
uniform vec3  uRamp[4];
uniform vec3  uTempCol;
uniform vec3  uShieldCol;
uniform vec3  uRailCol;
uniform vec3  uBreakAmber;
uniform vec3  uBreakHot;
uniform vec3  uDyingCol;
uniform vec3  uDyingHot;
uniform vec3  uSteel;
uniform vec3  uSealCol;

/* The guard-break fracture, shared verbatim with the initiative tracker's token
   overlay and card portraits and with the etched-chat crit crack. Only the field
   is shared; the colouring below is this shader's own, because that is the part
   that has to answer to what it is being drawn over. uSeed must be declared
   before either chunk — both hash against it. The dying veins are shared the
   same way, with the tracker's card and token overlay. */` + FX_GLSL_NOISE + FX_GLSL_BREAK_FIELD + FX_GLSL_BREAK_PULSE
  + FX_GLSL_DYING_NOISE + FX_GLSL_DYING_FIELD + `

/* One device pixel in p units. Set once in main(), read by the helpers below —
   GLSL ES 1.0 has no closures, so this is a global by necessity. */
float px;

/* ── The prelude's policy, restated in p ─────────────────────────────────
   Same thresholds (GL_BAND, GL_EDGE, GL_FADE_*, all imported), same
   brightness-preserving widening: a band that must grow to stay a pixel wide is
   dimmed by exactly the factor it grew, so its integrated light is unchanged
   rather than aliased into buzzing. */

float rbBand(float d, float halfW) {
  float w = max(halfW, px * GL_BAND);
  return exp(-abs(d) / w) * (halfW / w);
}

float rbGauss(float d, float halfW) {
  float w = max(halfW, px * GL_BAND);
  float x = d / w;
  return exp(-x * x) * (halfW / w);
}

float rbEdge(float e0, float e1, float x) {
  float m = (e0 + e1) * 0.5;
  float h = max(abs(e1 - e0), px * GL_EDGE) * 0.5;
  float s = e1 < e0 ? -1.0 : 1.0;
  return smoothstep(m - h * s, m + h * s, x);
}

/* Detail that cannot be filtered, only left out. */
float rbDetail(float w) {
  return smoothstep(GL_FADE_LO, GL_FADE_HI, w / px);
}

/* Antialiased coverage of an SDF: 1 inside, 0 outside, one pixel of transition. */
float rbCover(float d) {
  return 1.0 - smoothstep(-px * 0.5, px * 0.5, d);
}

/* A soft round blob — never a disc with an edge — floored at a pixel with its
   light preserved, so a small one fades rather than aliasing. */
float rbBlob(vec2 d, float r) {
  float w = max(r, px * GL_BAND);
  return exp(-dot(d, d) / (w * w)) * (r / w);
}

float sdBox(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0));
}

/* The cut sits above the baseline-aligned maximum, where the smaller
   glyphs leave space. The heel at the opposite end is sized independently. */
float sdCut(vec2 p, vec2 b, float c) {
  float k = (b.x + b.y - c) * 0.7071068;
  return max(sdBox(p, b), dot(p, vec2(0.7071068)) - k);
}

/* ── OKLab → sRGB ────────────────────────────────────────────────────────
   The forward transform happens in JS (features/resource-bars/ramp.mjs) so the
   shader pays only for this inverse, once. */
vec3 oklabToSrgb(vec3 c) {
  float l_ = c.x + 0.3963377774 * c.y + 0.2158037573 * c.z;
  float m_ = c.x - 0.1055613458 * c.y - 0.0638541728 * c.z;
  float s_ = c.x - 0.0894841775 * c.y - 1.2914855480 * c.z;

  float l = l_ * l_ * l_;
  float m = m_ * m_ * m_;
  float s = s_ * s_ * s_;

  vec3 lin = vec3(
     4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
  );
  lin = max(lin, vec3(0.0));
  return mix(lin * 12.92, 1.055 * pow(lin, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, lin));
}

/* The ramp, sampled at a health fraction. Indices are constant expressions:
   GLSL ES 1.0 does not promise dynamic indexing of uniform arrays in a fragment
   shader, and a driver that refuses it fails at compile time — which, for a
   shader whose failure mode is a silent fallback, means the effect simply
   vanishes on some machines and not others. */
vec3 rampAt(float t) {
  float s = clamp(t, 0.0, 1.0) * 3.0;
  float i = min(floor(s), 2.0);
  float f = s - i;
  vec3 a = i < 0.5 ? uRamp[0] : (i < 1.5 ? uRamp[1] : uRamp[2]);
  vec3 b = i < 0.5 ? uRamp[1] : (i < 1.5 ? uRamp[2] : uRamp[3]);
  /* Chroma is interpolated on its own, so a stop-to-stop step keeps its colour:
     the straight OKLab line sags in chroma between two hues, and between amber
     and Ink and Signal's deeper green that sag is an olive that reads as sick.
     Lightness and hue still follow the straight line. */
  vec3 lab = mix(a, b, f);
  float c = mix(length(a.yz), length(b.yz), f);
  float n = length(lab.yz);
  float hold = RAMP_CHROMA_HOLD * smoothstep(0.15, 0.45, f) * smoothstep(1.0, 0.6, f);
  if (n > 1e-4) lab.yz *= mix(1.0, c / n, hold);
  return oklabToSrgb(lab);
}

/* ── The idle loop ───────────────────────────────────────────────────────
   Every moving term goes through these two. rbPhase(k) is an angle that turns
   k whole times per loop; rbDrift(k, period) slides periodic noise by k whole
   periods per loop. Either way the loop's wrap is invisible, which is the only
   reason the loop can wrap at all. Pass whole numbers. */
float rbPhase(float k) {
  return uTime * LOOP_W * k;
}

float rbDrift(float k, float period) {
  return rbPhase(k) * period * 0.1591549431;
}

/* ── The dying clock ─────────────────────────────────────────────────────
   The same rule on its own clock, uDyingT, which the model freezes at death
   and under the shed without touching the liquid's idle loop. dyPhase(k) turns k
   whole times per loop; pass whole numbers. dyBeat is one heartbeat, a lub and a
   softer dub, at k beats per loop. */
float dyPhase(float k) {
  return uDyingT * LOOP_W * k;
}

float dyBeat(float k) {
  float th = dyPhase(k);
  return pow(0.5 + 0.5 * cos(th), 10.0) + 0.55 * pow(0.5 + 0.5 * cos(th - 0.95), 10.0);
}

/* Hash and value noise, periodic in x with the given lattice period so that a
   drift of whole periods is seamless. Seeded per token, so two creatures'
   liquids do not move in lockstep. */
float rbHash(vec2 i) {
  return fract(sin(dot(i, vec2(127.1, 311.7)) + uSeed * 1.7) * 43758.5453);
}

float rbNoise(vec2 x, float period) {
  vec2 i = floor(x);
  vec2 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  float i0 = mod(i.x, period);
  float i1 = mod(i.x + 1.0, period);
  float a = rbHash(vec2(i0, i.y));
  float b = rbHash(vec2(i1, i.y));
  float c = rbHash(vec2(i0, i.y + 1.0));
  float d = rbHash(vec2(i1, i.y + 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

/* ── The liquid's colour operations ──────────────────────────────────────
   The only three things a liquid may do to a colour, each unable to take it
   below the floor. resource-bar-check mirrors these bodies in JS and evaluates
   them, so change them only together with the check. */
const vec3 LUMA = vec3(0.299, 0.587, 0.114);

/* The one multiplication: the ramp colour scaled inside [lo, hi] by a field. */
vec3 rbShade(vec3 base, float field, float lo, float hi) {
  return base * mix(lo, hi, clamp(field, 0.0, 1.0));
}

/* Towards a lighter colour, channel by channel: no channel can drop. */
vec3 rbLighten(vec3 c, vec3 toward, float t) {
  return mix(c, max(c, toward), clamp(t, 0.0, 1.0));
}

/* Towards a grey of the same luma: paler, never darker (the weights sum to 1). */
vec3 rbSoften(vec3 c, float t) {
  return mix(c, vec3(dot(c, LUMA)), clamp(t, 0.0, 1.0));
}

/* Away from that grey: more colour at the same luma. Only negative channels are
   clamped, and raising a channel can only add light. */
vec3 rbSaturate(vec3 c, float t) {
  return max(vec3(dot(c, LUMA)) + (c - vec3(dot(c, LUMA))) * (1.0 + clamp(t, 0.0, 1.0)), vec3(0.0));
}

/* Towards amber: red lifted into its headroom (never lowered, even above 1),
   green and blue eased by at most 22% and 30% of t. Luma cannot fall below
   (1 - 0.3t) of the input — the only bounded loss any liquid may take, and lava
   alone takes it, once. */
vec3 rbWarm(vec3 c, float t) {
  return vec3(max(c.r, c.r + (1.0 - c.r) * 0.5 * clamp(t, 0.0, 1.0)), c.g * (1.0 - 0.22 * clamp(t, 0.0, 1.0)), c.b * (1.0 - 0.30 * clamp(t, 0.0, 1.0)));
}

/* Ink and Signal's chrome, generated from INK_SIGNAL in core/theme.mjs. The
   trough, the frame and the fracture's seams use these; no liquid does. The
   frame is ink-6 below and steel along its lit top: a hairline that separates
   the bar from any map, with no hue in it. */
const vec3 INK = ${v3(INK_SIGNAL.ink2)};
const vec3 INK0 = ${v3(INK_SIGNAL.ink0)};
const vec3 FRAME = ${v3(INK_SIGNAL.ink6)};
const vec3 STEEL = ${v3(INK_SIGNAL.steel)};
const vec3 PAPER = ${v3(INK_SIGNAL.paper)};
/* The low-health warning on the frame and its breath: Ink and Signal's alarm
   red. (The arterial red the fill itself sinks into stays deeper than any
   signal on purpose; it is the liquid, not the chrome.) */
const vec3 ALARM = ${v3(INK_SIGNAL.red)};
`;

/* ── The liquids ────────────────────────────────────────────────────────────
   Each liquid is four snippets: `functions` at file scope, and `fill` (writes
   fillCol), `wave` and `impact` spliced into main() so they read its locals
   directly. Every snippet must use only what main() has declared by the point it
   is spliced in, and every one is held to the same three rules the check tool
   enforces: smooth (no steps, no bands, no crisp shapes), never darker than
   base, and never touching the edge. */

export const LIQUID_CHUNKS = Object.freeze({
  /* Ink, or plasma: slow domain-warped swirls flowing along the tube, blended
     smoothly through a narrow range of the health colour. The calmest of the
     three and the default, because a fill that is always quietly moving is still
     a fill that is mostly not asking to be looked at. */
  ink: Object.freeze({
    functions: shadeConsts("ink") + tuningConsts("ink") + `
float inkField(vec2 lq, float driftA, float driftB, float fold) {
  /* Fewer, larger plumes: about a bar height and a third per swirl along the
     bar and two-thirds of one across it, so a 19px bar holds two or three of
     them and each is big enough to read. driftA must be whole turns of period
     12 and driftB of period 8, which the call sites guarantee. */
  vec2 w = vec2(lq.x * 0.75, lq.y * 1.5);
  vec2 warp = vec2(rbNoise(w * 0.5 + vec2(driftB, 1.7), 8.0),
                   rbNoise(w * 0.5 + vec2(-driftB, 5.3), 8.0));
  return rbNoise(w + (warp - 0.5) * fold + vec2(driftA, 0.0), 12.0);
}
`,
    fill: `
    /* Three light tones of the ramp hue swirling slowly along the tube: a vivid
       body, a lighter mid tone, and pale plumes where the field peaks, all
       blended. The surge pushes the swirls along after a change; the edge does
       not move. Bloodied, the ink slows to a quarter, folds and contrasts less,
       and goes pale and milky, so the change reads at a glance without anything
       getting darker. Both speeds are evaluated only in the narrow band either
       side of half, where they blend. */
    vec2 lqI = lq + vec2(uSurge * 0.45, 0.0);
    float fieldI = 0.0;
    if (uFlow > 0.5) {
      float quickI = bloodied < 0.999 ? inkField(lqI, rbDrift(4.0, 12.0), rbDrift(3.0, 8.0), 2.4) : 0.0;
      float slowI = bloodied > 0.001 ? inkField(lqI, rbDrift(1.0, 12.0), rbDrift(1.0, 8.0), 1.2) : 0.0;
      fieldI = mix(quickI, slowI, bloodied);
    } else {
      fieldI = rbNoise(vec2(lqI.x * 0.75, lqI.y * 1.5), 12.0);
    }
    /* High contrast between a vivid, saturated body and plumes that lift to a
       lighter tint of the same hue — never white, still only lighter, still
       blended over a wide soft band. The saturation lives in the body and eases
       off where the field brightens: a ramp colour already sits near 1.0 in its
       strongest channel, and saturating a bright pixel pushes that channel
       past it. */
    float ampI = mix(1.0, 0.45, bloodied);
    fillCol = rbShade(base, mix(0.5, smoothstep(0.25, 0.60, fieldI), ampI), SHADE_LO, SHADE_HI);
    fillCol = rbSaturate(fillCol, INK_SATURATE * (1.0 - smoothstep(0.25, 0.60, fieldI)) * (1.0 - bloodied));
    fillCol = rbLighten(fillCol, mix(base, vec3(1.0), 0.35), smoothstep(0.45, 0.70, fieldI) * 0.35 * ampI);
    fillCol = rbLighten(fillCol, mix(base, vec3(1.0), INK_PLUME), smoothstep(0.58, 0.85, fieldI) * 0.95 * ampI);
    fillCol = rbSoften(fillCol, 0.50 * bloodied);
    fillCol = rbLighten(fillCol, mix(base, vec3(1.0), 0.40), 0.30 * bloodied);
    fillCol = rbLighten(fillCol, mix(base, vec3(1.0), 0.50), abs(uSurge) * 0.18);
`,
    wave: `
  if (uWave > 0.001) {
    float wx = mix(fx0 - 0.14, fx1 + 0.14, clamp(uWaveX, 0.0, 1.0));
    float dir = uHeal > 0.5 ? 1.0 : -1.0;
    float wd = (p.x - wx) * dir;
    float area = mix(max(mFill, mGhost), mFill, uHeal) * uWave;
    vec3 waveCol = mix(vec3(1.0, 0.22, 0.08), vec3(0.20, 0.90, 0.64), uHeal);
    float behind = max(-wd, 0.0);
    /* A soft plume of lighter ink behind the front, clouded by low-frequency
       noise, fading ahead of the front rather than stopping at a line. */
    float cloudW = rbNoise(vec2(p.x * 1.3 - uWaveX * 6.0, p.y * 2.4 + 1.0), 64.0);
    float plume = exp(-behind / 0.55) * (1.0 - smoothstep(-0.04, 0.04, wd)) * (0.65 + 0.35 * cloudW);
    C = rbLighten(C, mix(waveCol, vec3(1.0), 0.40), plume * area * 0.75);
    C += mix(waveCol, vec3(1.0), 0.40) * rbGauss(wd, 0.09) * area * 0.80;
    C += waveCol * rbGauss(wd, 0.09) * uWave * mTrough * 0.18;
  }
`,
    impact: `
  if (uHit > 0.001) {
    vec2 hp = vec2(p.x - mix(fx0, fx1, uHitX), p.y * 1.55);
    float r = length(hp);
    float grow = 1.0 - uHit;
    float radius = grow * 1.05;
    vec3 hitCol = mix(vec3(1.00, 0.42, 0.34), vec3(0.55, 1.00, 0.72), uHeal);
    /* A soft burst of ink: a wide ring of light and round blobs blooming out of
       the wound, each fading as it spreads. */
    float splash = rbGauss(r - radius, 0.08) * uHit * uHit * 0.8;
    for (int n = 0; n < 5; n++) {
      float fn = float(n);
      float ang = fn * 1.2566371 + uSeed;
      vec2 c = vec2(cos(ang), sin(ang) * 0.55) * radius * 0.85;
      splash += rbBlob(hp - c, 0.10 + 0.14 * grow) * uHit * uHit * 0.9;
    }
    /* Droplets drifting along the bar's own axis: which way the ink went. */
    float drops = 0.0;
    for (int n = 0; n < 4; n++) {
      float fn = float(n);
      float side = mod(fn, 2.0) < 0.5 ? -1.0 : 1.0;
      vec2 c = vec2(side * radius * (1.15 + fn * 0.22), (fn - 1.5) * 0.18 * grow);
      drops += rbBlob(hp - c, 0.07);
    }
    C += hitCol * (splash + drops * uHit * uSpark * 1.1 * (1.0 - uHeal * 0.4))
       * mix(1.0, 0.45, 1.0 - hero) * mBody;
  }
`,
  }),

  /* Mercury: a soft, light metallic sheen. The health colour silvered a little,
     a broad highlight riding high in the tube, and slow undulations along it —
     read as liquid metal from its smoothness and its light, not from hard
     reflection bands. */
  mercury: Object.freeze({
    functions: shadeConsts("mercury") + tuningConsts("mercury"),
    fill: `
    /* A body in the health colour — silvered a little and lifted slightly
       towards cool and warm pearl tints that drift slowly along it — and one
       broad, soft sheen gliding the length of the bar, slanted with the tube's
       curve. The travelling highlight is what reads as reflective, so the body
       does not have to be pale to read as metal (LIQUID_BODY). Bloodied, the
       sheen slows to a third, spreads and fades, and the body goes a little
       milkier while keeping its hue. The surge rolls the sheen along after a
       change. */
    vec2 lqM = lq + vec2(uSurge * 0.40, 0.0);
    float glide = uFlow > 0.5 ? 1.0 : 0.0;
    fillCol = rbShade(base, 0.5 + 0.5 * fy, SHADE_LO, SHADE_HI);
    fillCol = rbSoften(fillCol, mix(MERCURY_SOFTEN, MERCURY_SOFTEN_BLOODIED, bloodied));
    float pearl = 0.5 + 0.5 * sin(lqM.x * 0.9 + rbPhase(3.0) * glide + uSeed);
    fillCol = rbLighten(fillCol, mix(mix(base, vec3(0.90, 0.96, 1.00), MERCURY_PEARL_TINT),
                                     mix(base, vec3(1.00, 0.95, 0.97), MERCURY_PEARL_TINT), pearl), MERCURY_PEARL);
    float quickS = pow(0.5 + 0.5 * cos(lqM.x * 2.1 - fy * 0.45 - rbPhase(24.0) * glide), 4.0);
    float slowS = pow(0.5 + 0.5 * cos(lqM.x * 2.1 - fy * 0.45 - rbPhase(8.0) * glide), 2.0);
    float sheenQ = mix(quickS, slowS * 0.45, bloodied);
    fillCol = rbLighten(fillCol, mix(base, vec3(1.0), MERCURY_SHEEN),
                        sheenQ * (0.55 + 0.45 * smoothstep(-0.6, 0.9, fy)) * 0.90);
    fillCol = rbLighten(fillCol, mix(base, vec3(1.0), 0.55), MERCURY_MILK * bloodied + abs(uSurge) * 0.15);
`,
    wave: `
  if (uWave > 0.001) {
    float wx = mix(fx0 - 0.14, fx1 + 0.14, clamp(uWaveX, 0.0, 1.0));
    float dir = uHeal > 0.5 ? 1.0 : -1.0;
    float wd = (p.x - wx) * dir;
    float area = mix(max(mFill, mGhost), mFill, uHeal) * uWave;
    vec3 waveCol = mix(vec3(1.0, 0.22, 0.08), vec3(0.20, 0.90, 0.64), uHeal);
    float behind = max(-wd, 0.0);
    /* Soft ripples of light behind the front — a sine, never a band — whose
       modulation is left out once it can no longer hold a few pixels. */
    float wake = exp(-behind / 0.45) * (1.0 - smoothstep(-0.04, 0.04, wd));
    float ripW = 0.70 + 0.30 * sin(behind * 9.0) * rbDetail(0.22);
    C = rbLighten(C, mix(waveCol, vec3(1.0), 0.50), wake * ripW * area * 0.70);
    C += mix(waveCol, vec3(1.0), 0.50) * rbGauss(wd, 0.08) * area * 0.85;
    C += waveCol * rbGauss(wd, 0.08) * uWave * mTrough * 0.20;
  }
`,
    impact: `
  if (uHit > 0.001) {
    vec2 hp = vec2(p.x - mix(fx0, fx1, uHitX), p.y * 1.55);
    float r = length(hp);
    float grow = 1.0 - uHit;
    float radius = grow * 1.05;
    vec3 hitCol = mix(vec3(1.00, 0.42, 0.34), vec3(0.55, 1.00, 0.72), uHeal);
    vec3 chrome = mix(hitCol, vec3(1.0), 0.55);
    /* Ripple rings: three soft concentric swells, the outermost the brightest. */
    float ring = rbGauss(r - radius, 0.055) * 1.0
               + rbGauss(r - radius * 0.66, 0.05) * 0.65
               + rbGauss(r - radius * 0.38, 0.045) * 0.40;
    ring *= uHit * uHit;
    /* Soft droplets thrown along the bar that part in two as they fly. */
    float drops = 0.0;
    float apart = smoothstep(0.25, 0.75, grow);
    for (int n = 0; n < 4; n++) {
      float fn = float(n);
      float side = mod(fn, 2.0) < 0.5 ? -1.0 : 1.0;
      float fly = radius * (1.12 + fn * 0.20);
      vec2 c0 = vec2(side * fly, (fn - 1.5) * 0.10 + apart * 0.11);
      vec2 c1 = vec2(side * fly * 1.04, (fn - 1.5) * 0.10 - apart * 0.11);
      float rad = mix(0.085, 0.06, apart);
      drops += rbBlob(hp - c0, rad) + rbBlob(hp - c1, rad) * smoothstep(0.2, 0.4, grow);
    }
    C += chrome * (ring + drops * uHit * uSpark * 1.1 * (1.0 - uHeal * 0.3))
       * mix(1.0, 0.45, 1.0 - hero) * mBody;
  }
`,
  }),

  /* Lava: a bright molten glow in the health colour, slowly convecting. Soft and
     continuous everywhere, which is what keeps it distinct from the guard-break
     fracture — sharp gold lines — that it sometimes carries, and under a break it
     calms so that fracture is the only structure on the bar. */
  lava: Object.freeze({
    functions: shadeConsts("lava") + tuningConsts("lava") + `
float lavaField(vec2 lq, float drift) {
  /* Pools about a bar height across; drift must be whole turns of period 16,
     which the call sites guarantee (the finer octave takes twice as many). */
  vec2 w = vec2(lq.x * 1.0, lq.y * 1.8);
  return rbNoise(w + vec2(drift, 0.0), 16.0) * 0.7
       + rbNoise(w * 2.0 + vec2(-drift * 2.0, 3.1), 16.0) * 0.3;
}
`,
    fill: `
    /* A warm, saturated glow with brighter pools drifting through it, each
       swelling and easing on its own slow pulse, and a faint heat shimmer
       rising through the body. Bloodied: the pools slow to a third and soften,
       the pulse and the shimmer calm, and the glow goes paler. Under a guard
       break it calms further — variation flattens, highlights ease — so the
       sharp gold fracture is the only structure on the bar. It never darkens. */
    float calm = LAVA_BREAK_CALM * uBreak;
    vec2 lqL = lq + vec2(uSurge * 0.40, 0.0);
    float heat = 0.0;
    if (uFlow > 0.5) {
      float quickL = bloodied < 0.999 ? lavaField(lqL, rbDrift(3.0, 16.0)) : 0.0;
      float slowL = bloodied > 0.001 ? lavaField(lqL, rbDrift(1.0, 16.0)) : 0.0;
      heat = mix(quickL, slowL, bloodied);
    } else {
      heat = lavaField(lqL, 0.0);
    }
    heat = smoothstep(0.25, 0.85, heat);
    heat = mix(heat, 0.5, 0.40 * bloodied);
    heat = mix(heat, 0.5, calm);
    float pulse = mix(0.5 + 0.5 * sin(rbPhase(20.0) + heat * 3.0),
                      0.5 + 0.5 * sin(rbPhase(7.0) + heat * 3.0), bloodied);
    fillCol = rbShade(base, heat, SHADE_LO, SHADE_HI);
    /* The warmth: the whole body leans amber, deliberately biasing the health
       colour — green lava is a yellow-leaning green, blue lava a warmer blue,
       red stays red. The one bounded loss of luminance in any liquid. */
    fillCol = rbWarm(fillCol, LAVA_WARMTH);
    fillCol = rbLighten(fillCol, mix(base, vec3(1.0, 0.72, 0.30), 0.35), mix(0.40, 0.25, bloodied));
    float pools = smoothstep(0.45, 0.95, heat) * mix(0.55 + 0.45 * pulse, 0.60 + 0.15 * pulse, bloodied);
    /* The pools lean towards their gold and no further — the target is never
       past 1.0 — and the saturation eases off where it is hottest, where a
       saturated amber would push red straight through its ceiling. */
    fillCol = rbLighten(fillCol, mix(base, vec3(1.0, 0.86, 0.48), LAVA_POOL),
                        pools * mix(1.0, 0.50, bloodied) * (1.0 - calm));
    fillCol = rbSaturate(fillCol, mix(LAVA_SATURATE, LAVA_SATURATE_BLOODIED, bloodied) * (1.0 - heat));
    float shimmerL = 0.0;
    if (uFlow > 0.5) shimmerL = 0.5 + 0.5 * sin(lqL.y * 7.0 - rbPhase(48.0) + 1.5 * sin(lqL.x * 2.2 + rbPhase(9.0)));
    fillCol = rbLighten(fillCol, mix(base, vec3(1.0), 0.40), shimmerL * mix(0.14, 0.05, bloodied) * (1.0 - calm));
    fillCol = rbSoften(fillCol, 0.20 * bloodied);
    fillCol = rbLighten(fillCol, mix(base, vec3(1.0), 0.35), 0.18 * bloodied + abs(uSurge) * 0.18);
`,
    wave: `
  if (uWave > 0.001) {
    float wx = mix(fx0 - 0.14, fx1 + 0.14, clamp(uWaveX, 0.0, 1.0));
    float dir = uHeal > 0.5 ? 1.0 : -1.0;
    float wd = (p.x - wx) * dir;
    float area = mix(max(mFill, mGhost), mFill, uHeal) * uWave;
    vec3 waveCol = mix(vec3(1.0, 0.22, 0.08), vec3(0.20, 0.90, 0.64), uHeal);
    float behind = max(-wd, 0.0);
    /* A flare: the glow behind the front runs hotter in the wave's colour, one
       broad soft swell rather than anything with an edge. */
    float flare = exp(-behind / 0.60) * (1.0 - smoothstep(-0.05, 0.05, wd));
    vec3 flareCol = mix(waveCol, vec3(1.0, 0.92, 0.75), 0.40);
    C = rbLighten(C, flareCol, flare * area * 0.80);
    C += flareCol * rbGauss(wd, 0.10) * area * 0.90;
    C += waveCol * rbGauss(wd, 0.10) * uWave * mTrough * 0.20;
  }
`,
    impact: `
  if (uHit > 0.001) {
    vec2 hp = vec2(p.x - mix(fx0, fx1, uHitX), p.y * 1.55);
    float r = length(hp);
    float grow = 1.0 - uHit;
    float radius = grow * 1.05;
    vec3 hitCol = mix(vec3(1.00, 0.42, 0.34), vec3(0.55, 1.00, 0.72), uHeal);
    /* A flare at the wound, and one soft ring leaving it. */
    float flareHit = exp(-r / (0.10 + 0.35 * grow)) * uHit * uHit * 1.2;
    float ring = rbGauss(r - radius, 0.08) * uHit * uHit * 0.8;
    /* Soft embers on ballistic arcs — up, then down — cooling as they go. */
    float embers = 0.0;
    for (int n = 0; n < 6; n++) {
      float fn = float(n);
      float side = mod(fn, 2.0) < 0.5 ? -1.0 : 1.0;
      float vx = side * (0.8 + 0.9 * rbHash(vec2(fn, 7.3)));
      float vy = 0.55 + 0.5 * rbHash(vec2(fn, 1.9));
      vec2 c = vec2(vx * grow * 1.1, vy * grow - 1.3 * grow * grow);
      embers += rbBlob(hp - c, 0.03 + 0.05 * uHit);
    }
    vec3 emberCol = mix(hitCol, vec3(1.0, 0.92, 0.60), uHit);
    C += (hitCol * (flareHit + ring) + emberCol * embers * uHit * uSpark * 1.3)
       * mix(1.0, 0.45, 1.0 - hero) * mBody;
  }
`,
  }),
});

const MAIN = `
void main(void) {
  vec2 uv = vTextureCoord;
  vec2 p  = (vec2(uv.x, 1.0 - uv.y) - 0.5) * vec2(uAspect, 1.0);
  vec2 b  = vec2(uAspect, 1.0) * 0.5;
  px = max(uTexel * uAspect, 0.000001);

  float hero = 1.0 - step(0.5, uRole);

  /* An authorised readout sits inside the full-height bar. A numbers-off
     ribbon stays compact and opens on damage. Left, right and the scale
     remain identical, including when a hover changes permissions. */
  float lifted = hero * (1.0 - max(uDying, uDead));
  float shortfall = 1.0 - smoothstep(0.25, 0.5, uFrac / max(uCeil, 0.0001));
  float injury = max(shortfall, max(uHit, uWound));
  float rise = max(max(uDying, uDead), max(uBreak, step(0.0001, uReadout)));
  float padY = mix(0.15, 0.10, hero);
  float bottom = padY - b.y;
  float top = mix(-bottom, -0.09 + 0.15 * injury, hero * (1.0 - rise));
  float translation = 0.5 * (top + bottom);
  p.y -= translation;
  vec2 bb = vec2(b.x - BODY_INSET, (top - bottom) * 0.5);

  float hb = clamp(p.y / max(bb.y, 0.0001), -1.0, 1.0);

  /* The casing stays opaque on a bright map. Secondary rails are thinner
     than the HP well and need their own smaller lip at token scale. */
  float sw  = min(0.052, max(0.022, px * 0.93));
  float lip = mix(0.014, 0.017, hero);

  /* The cut is proportional to the bar, not absolute: a fixed one is a nick on
     a gargantuan creature's bar and half the end of a familiar's. */
  float dBody   = sdCut(p, bb, bb.y * CUT);
  /* The heel under the first cell echoes the cut over the denominator. */
  dBody = max(dBody, (-p.x - p.y - bb.x - bb.y + bb.y * 0.58) * 0.7071068);
  float dTrough = dBody + sw;

  /* The liquid never displaces the measured edge. */
  float dFillA  = dTrough + lip;

  float mBody   = rbCover(dBody);
  float mStroke = clamp(mBody - rbCover(dBody + sw), 0.0, 1.0);
  float mTrough = rbCover(dTrough);
  float mFillA  = rbCover(dFillA);

  float fx0 = -bb.x + sw + lip;
  float fx1 =  bb.x - sw - lip;
  float span = max(fx1 - fx0, 0.0001);
  float fillX  = mix(fx0, fx1, clamp(uFrac,  0.0, 1.0));
  float ghostX = mix(fx0, fx1, clamp(uGhost, 0.0, 1.0));

  /* The fill's own height, -1 at its bottom and 1 at its top, for the liquids'
     soft vertical light. Never used to place the edge. */
  float fh = max(bb.y - sw - lip, 0.0001);
  float fy = clamp(p.y / fh, -1.0, 1.0);

  /* ── Palette ───────────────────────────────────────────────────────────
     The chrome has no hue (Ink and Signal's Signal Rule): the frame is ink and
     steel, so the only colour on a bar is the reading.

     "Bloodied" (under half) is a state of the *liquid* — each shows it in its own
     idiom, paler and calmer, never darker — so the colour itself stays on the
     ramp rather than being dragged towards a darker danger colour. */
  /* Under a recoverable ceiling (Trauma) the bar's length is hit points over
     the character's whole maximum, and the verdict is still hit points over what
     can be recovered: hpN. Every other bar has uCeil 1, and hpN is uFrac. */
  float ceilN = clamp(uCeil, 0.0001, 1.0);
  float hpN = clamp(uFrac / ceilN, 0.0, 1.0);
  float bloodied = hero * (1.0 - smoothstep(0.485, 0.50, hpN));
  float rampT = clamp(hpN / 0.72, 0.0, 1.0);
  vec3 base = uRole < 0.5 ? rampAt(rampT) : (uRole < 1.5 ? uRailCol : uShieldCol);
  float grey = dot(base, vec3(0.299, 0.587, 0.114));
  base = mix(base, vec3(grey), mix(0.24, 0.06, hero));
  base = mix(base, uTempCol, 0.16 * smoothstep(0.6, 1.0, hpN) * hero);
  /* …and the bottom of the range goes further, into a hot arterial red that no
     ramp stop reaches. This is the one place the fill is allowed to editorialise,
     because "you are about to die" is not a shade of the same information. */
  base = mix(base, vec3(1.000, 0.106, 0.153), uLow * 0.55 * hero);
  /* Dying takes the primary bar over: the liquid keeps its own motion but turns
     orchid and goes calm the way bloodied does — slower, gentler, paler, never
     darker — because the gauge is not hit points and must not read as a shade of
     them. */
  float dyingOn = uDying * hero;
  base = mix(base, uDyingCol * mix(vec3(1.0), uDyingCol, DYING_DEPTH), dyingOn);
  bloodied = max(bloodied, dyingOn);

  /* ── The trough ────────────────────────────────────────────────────────*/
  /* Unfilled cells stay readable across the whole scale, even at 1 HP. */
  vec3 troughCol = mix(INK, FRAME, 0.24 + 0.44 * smoothstep(-1.0, 0.85, hb));
  troughCol = mix(INK0, troughCol, mFillA);

  float breathe = 0.5 + 0.5 * sin(rbPhase(4.0));
  float depth = smoothstep(-0.95, 0.65, hb);

  /* ── The liquid ────────────────────────────────────────────────────────
     lq is fill-local: x from the empty end of the tube, y the bar's own, both
     in bar heights. */
  vec2 lq = vec2(p.x - fx0, p.y);
  vec3 fillCol = vec3(0.0);
  if (hero > 0.5) {
/*__FILL__*/
  } else {
    /* Rails: a flat plate with a lit top edge. Not health, so not liquid. */
    fillCol = base * (0.20 + 0.34 * depth);
    fillCol += base * rbGauss(hb + 0.70, 0.22) * 0.42;
    fillCol += mix(base, vec3(1.0), 0.68) * rbBand(hb - 0.81, 0.035) * 0.65;
    fillCol += base * rbBand(hb + 0.83, 0.045) * 0.38;
  }
  /* A dying gauge gets back the orchid bloodied's calm paled out of it — at the
     same luma, so nothing the liquid did is made darker. */
  fillCol = rbSaturate(fillCol, DYING_SAT * dyingOn);
  // The warning brightens the liquid on the breath's clock; it never dims it.
  fillCol += base * uLow * hero * (0.12 + 0.34 * breathe);

  /* ── Segments ──────────────────────────────────────────────────────────
     Real gaps between discrete plates, not grooves cut into one continuous
     bar. A groove says "one quantity, subdivided for counting"; a gap says
     "assembled from parts", which is what every game HUD in this idiom says. */
  float segMask = 1.0;
  /* Hit-point divisions leave with the hit points, fading out as the ticker or
     the flatline takes the bar: both are one continuous track — doomed's share of
     it is hatched, not divided off. Faded rather than switched, or every plate
     pops out halfway through the orchid's arrival. */
  float segN = uSeg;
  float segFade = hero * (1.0 - max(uDying, uDead));
  if (segN > 0.5 && segFade > 0.001) {
    float segW = span / segN;
    /* Dividers lean along the 115° cut while the actual value stays
       vertical. Centre each gap on its division and leave the end cells
       whole. On crowded bars the lean contracts before the plates vanish. */
    float xSlot = p.x - fx0 - fy * min(fh * 0.4663, segW * 0.20);
    float sx = fract(clamp(xSlot / span, 0.0, 1.0) * segN) * segW;
    /* Sized in the *world*, so it scales with the canvas. uSegW arrives in bar
       heights: the host divides the setting ("pixels at 100% zoom") by the
       bar's own world height.

       Floored at a pixel and a half rather than faded out, which is what keeps
       the reason it was ever pinned to device pixels: a fixed geometry width is
       ~2px on a retina display and sub-pixel on an ordinary one, where it would
       vanish — and the divisions are the colour-blind position channel. The
       segW cap keeps a bar with many divisions from becoming more gap than
       plate. */
    float gapP = min(max(uSegW, px * 1.5), segW * 0.32);
    float dist = min(sx, segW - sx);
    float gap = gapP * 0.5;
    if (xSlot < segW * 0.5 || xSlot > span - segW * 0.5) dist = segW;
    segMask = 1.0 - (1.0 - smoothstep(gap - px * 0.5, gap + px * 0.5, dist)) * segFade;
  }

  /* ── The edge ──────────────────────────────────────────────────────────
     A straight, sharp vertical line exactly at the value: a function of x and
     the value only, one device pixel of antialiasing, nothing that depends on
     the height. The chip trail's edge is cut the same way. */
  float fillEdge = rbEdge(fillX + px * 0.5, fillX - px * 0.5, p.x);
  float mFill  = mFillA * fillEdge * segMask;
  float chipOn = smoothstep(0.0, 0.004, uGhost - uFrac);
  float mGhost = mFillA * rbEdge(ghostX + px * 0.5, ghostX - px * 0.5, p.x) * segMask
               * (1.0 - mFill) * chipOn;

  /* ── The chip trail ────────────────────────────────────────────────────
     The span that was just lost. It is cut white-hot and cools over its own
     lifetime rather than appearing pre-cooled: a trail that is the same colour
     the instant it is cut and half a second later carries no information about
     *when* — which, in a round where three things hit the same creature, is the
     only thing that tells the three apart. */
  vec3 ghostCol = mix(uBreakAmber * 0.20, uBreakHot * 0.72, uChip);
  float shard = rbBand(p.y - sin(p.x * 3.2 + uSeed) * 0.19, 0.018)
              + rbBand(p.y + p.x * 0.12 - 0.10, 0.012);
  ghostCol += uBreakHot * shard * uChip * 0.65;

  // A broad luminous shield band is distinct from the health material.
  float tempX = mix(fx0, fx1, clamp(uTemp, 0.0, 1.0));
  float tempOn = step(0.001, uTemp) * hero;
  float mTempArea = mFillA * rbEdge(tempX + px, tempX - px, p.x)
                  * rbEdge(0.04, 0.18, hb) * tempOn;

  /* One family of diagonal ribs, not two crossed ones: parallel ribs read as
     plating, and plating is what temporary hit points are. Drawn as bright
     lines rather than as filled cells, so the shield adds light to the fill
     underneath instead of masking it. */
  float sc = SHIELD_PITCH;
  float k = (p.x + p.y * 1.35) / sc;
  /* fract() gives distance along the gradient; the ribs run perpendicular to
     it, so divide by the gradient's length to get a real distance and keep the
     rib the same width whatever angle it is set at. */
  float dRib = abs(fract(k) - 0.5) * sc / 1.675;
  float ribW = max(px * 1.1, 0.020);
  float lattice = rbBand(dRib, ribW) * rbDetail(sc * 0.5);

  /* A slow shimmer travelling along it, so it reads as held rather than
     painted. */
  float shimmer = 0.5 + 0.5 * sin(p.x * 5.5 - rbPhase(8.0));

  /* ── The leading edge's light ──────────────────────────────────────────
     A glow *on* the liquid just behind the edge; it softens nothing about the
     edge itself. At rest it is a tint of the liquid screened on (HEAD_GLOW), so
     it cannot reach white; only a heal bloom adds light past 1.0. */
  float headIn = rbGauss(p.x - fillX, 0.055 + 0.11 * uBloom) * mFill;
  vec3 headCol = mix(base, vec3(1.0), HEAD_TINT + HEAD_TINT_BLOOM * uBloom);

  /* Graphite casing, with machined shoulders and a scale along its foot.
     The three calibration cuts remain one pixel wide on the map. */
  float casing = smoothstep(0.0, 0.04 + px, 0.36 - (bb.x - abs(p.x)));
  vec3 strokeCol = mix(FRAME, STEEL, max(casing, 0.58 * smoothstep(-0.75, 0.92, hb)));
  float scaleY = p.y + bb.y;
  float tickMark = 0.0;
  if (hero > 0.5 && uSeg > 0.5) {
    /* Major quarter marks and short graduations sit in the gutter,
       outside the liquid. At token scale only the quarters survive. */
    float unit = span / 20.0;
    float tickX = (p.x - fx0) / unit;
    float n = floor(tickX + 0.5);
    float major = 1.0 - step(0.5, mod(n, 5.0));
    float visible = mix(smoothstep(3.0, 6.0, unit / px), 1.0, major);
    float tickY = mix(0.032, 0.079, major);
    tickMark = rbCover(abs(tickX - n) * unit - px * 0.64)
             * rbCover(abs(scaleY + tickY * 0.5) - max(px * 0.82, tickY * 0.55))
             * visible * step(0.5, n) * step(n, 19.5);
  }
  tickMark *= hero * step(0.5, uSeg) * (1.0 - max(uDying, uDead));

  /* ── Compose ───────────────────────────────────────────────────────────*/
  vec3 C = vec3(0.0);
  float A = 0.0;

  C = mix(C, troughCol, mTrough); A = mix(A, 1.0, mTrough);

  C = mix(C, ghostCol, mGhost);
  C = mix(C, fillCol, mFill);

  /* ── The change wave ───────────────────────────────────────────────────
     Crosses the whole bar in the direction the value moved, in the liquid's own
     idiom: it only ever lightens what it crosses, and nothing is drawn ahead of
     its front. */
/*__WAVE__*/
  /* The shield plate: a translucent pane over the fill, then its lattice, its
     top rim, and a hot leading edge where it ends. */
  vec3 shieldPane = uTempCol * (0.65 + 0.35 * shimmer);
  C = mix(C, shieldPane, mTempArea * 0.58);
  C += uTempCol * lattice * mTempArea * (0.50 + 0.25 * shimmer);
  C += uTempCol * rbBand(hb - 0.70, 0.07) * mTempArea * 1.20;
  C += uTempCol * rbBand(hb - 0.20, 0.045) * mTempArea * 0.85;
  /* Leading edge, pushed above 1.0 so the bloom pass finds it. */
  C += uTempCol * rbGauss(p.x - tempX, 0.045) * mTempArea * 1.65;
  /* Screened at rest: it takes a share of each channel's remaining headroom, so
     it lightens towards its tint and stops short of 1.0. The heal bloom's share
     is added outright, which is the point of it. */
  C += max(vec3(1.0) - C, vec3(0.0)) * headCol * headIn * HEAD_REST;
  C += headCol * headIn * HEAD_BLOOM * uBloom;

  /* ── The recoverable ceiling ───────────────────────────────────────────
     Trauma and Drained take the top of a character's Hit Points away
     until they rest. That span is sealed: a flat plate where the well was, a
     little of the tone for the Trauma count in it, closed by one line
     at the ceiling in that tone. It is not liquid and not trough; the fill can
     never reach it, because the reading is on the whole maximum and Hit Points
     stop at the ceiling. The line stands on the plate's side of the ceiling and
     both give way to the fill and to temporary Hit Points: a character rests at
     the ceiling, and a line centred on it would paint the liquid's last pixel
     in the tone; while a ceiling is still opening the fill may be past it.

     The plate is always hatched, in the doomed zone's language: hairlines at
     45°, each sized in device pixels alone, on a pitch that scales with the bar
     and is floored at four device pixels. That hatch is what tells a sealed
     span from Hit Points merely lost, with or without dividers. At rest it is
     the suite's quiet steel; at Trauma 3 and over (the penalty zone) it lights in
     the tone.

     uCeil arrives 1 on the rails, on every bar without a ceiling and on any bar
     whose viewer may not read its numbers, and this is skipped. */
  float sealOn = hero * (1.0 - step(SEAL_SHUT, uCeil));
  if (sealOn > 0.5) {
    float ceilX = mix(fx0, fx1, ceilN);
    float mSeal = mFillA * rbEdge(ceilX - px * 0.5, ceilX + px * 0.5, p.x) * (1.0 - mFill) * (1.0 - mTempArea);
    vec3 sealPlate = mix(mix(INK0, FRAME, SEAL_PLATE), uSealCol, SEAL_TINT * SEAL_PLATE);
    C = mix(C, sealPlate, mSeal);
    float sealP = max(DYING_HATCH, px * 4.0);
    float sealD = abs(fract((p.x + p.y) / sealP) - 0.5) * sealP * 0.7071068;
    float sealW = px * 0.9;
    float sealHatch = 1.0 - smoothstep(sealW * 0.5, sealW * 0.5 + px, sealD);
    C = mix(C, STEEL, sealHatch * mSeal * SEAL_REST * (1.0 - uWound));
    C += uSealCol * sealHatch * mSeal * uWound * SEAL_HATCH;
    float seamW = px * SEAL_SEAM_PX;
    float seam = (1.0 - smoothstep(seamW * 0.5, seamW * 0.5 + px, abs(p.x - ceilX - seamW * 0.5))) * mFillA * (1.0 - mFill);
    C = mix(C, uSealCol, seam * SEAL_SEAM);
  }

  C = mix(C, strokeCol, mStroke); A = mix(A, 1.0, mStroke);

  /* Shield break: fractures wide enough to survive the 12px rail that is the
     only size this is ever drawn at, plus a drop in value and saturation. */
  if (uRole > 1.5 && uCracked > 0.001) {
    float c = rbBand(p.x * 0.9 + p.y * 2.1 + 0.35, 0.055)
            + rbBand(p.x * 0.9 - p.y * 1.7 - 0.90, 0.045)
            + rbBand(p.x * 0.9 + p.y * 2.4 - 2.10, 0.050);
    c *= mTrough * uCracked;
    C = mix(C, INK0, clamp(c, 0.0, 1.0) * 0.90);
    C = mix(C, vec3(dot(C, vec3(0.299, 0.587, 0.114))) * 0.72, uCracked * 0.65);
  }

  /* ── Guard break ───────────────────────────────────────────────────────
     The creature's guard has been shattered, so the *instrument* is shattered:
     one fracture across the whole body — trough, fill and frame alike — clipped
     to the silhouette by mBody so the cut corner cuts the cracks too and nothing
     lands out in the bloom margin.

     It is the same fracture the initiative tracker puts on the token and on the
     card, from the same field in core/fx-glsl.mjs, on the same clock.

     **It cuts before it lights**: the seam darkens the material it crosses and
     the light goes *in* the seam. **It does not touch the reading**: no
     desaturation, no dimming of the fill. (The lava liquid calms its own
     variation while this is on, which is a statement about the lava's light,
     not about the hit points.)

     uBreak arrives 0 on the rails, so this branch — the most expensive thing in
     the shader — is skipped on every bar that is not a broken creature's own. */
  if (uBreak > 0.001) {
    vec2 imp = vec2(mix(fx0, fx1, clamp(uBreakX, 0.0, 1.0)), bb.y * 0.22);
    float breakClock = min(uBreakT, 0.715) + max(0.0, uBreakT - 0.715) * 0.5;
    // Refraction bends the fracture into the bevel instead of cutting it off.
    float bevelY = smoothstep(0.50, 0.96, abs(hb));
    float bevelX = smoothstep(bb.x - 0.24, bb.x, abs(p.x));
    vec2 fractureP = p;
    fractureP.x += sin(hb * 2.6) * bevelY * 0.10;
    fractureP.y += sin(p.x * 2.1 + uSeed) * bevelX * 0.065;
    fractureP.y *= 1.0 + bevelY * 0.18;
    vec4 fld = gluBreakField(fractureP, imp, breakClock, BREAK_THICK, px,
                             BREAK_DENSE, max(uAspect * BREAK_REACH, 1.6));
    float crack = fld.x;
    float halo = fld.y;
    float hotCore = fld.z * (1.0 - smoothstep(0.12, 0.55, uBreakT));
    float glowFlow = fld.w * uBreakFlow;
    float bpulse = gluBreakPulse(breakClock);
    float edgeFade = smoothstep(0.004, 0.11, -dBody);
    // Quiet the right-side reading area with a soft falloff, not a label box.
    float readZone = smoothstep(0.25, 0.52, (p.x - fx0) / span)
                   * (1.0 - smoothstep(0.34, 0.78, abs(hb)));
    float variation = 0.55 + 0.45 * smoothstep(-0.7, 0.8,
                      sin(p.x * 2.3 + p.y * 5.1 + uSeed));
    float amt = uBreak * mBody * edgeFade * (1.0 - readZone * 0.94);
    C *= 1.0 - readZone * uBreak * 0.24;
    float filament = pow(clamp(crack, 0.0, 1.0), 2.6);
    float shoulder = sqrt(clamp(crack, 0.0, 1.0));
    float gleam = glowFlow * (0.35 + 0.25 * bpulse);

    C = mix(C, INK0, shoulder * amt * 0.56);
    C += uBreakAmber * shoulder * amt * 0.34 * variation;
    C += mix(uBreakAmber, uBreakHot, 0.76) * crack * amt * 0.50 * variation;
    C += uBreakHot * filament * amt * (0.25 * variation + gleam * 0.60);
    C += uBreakAmber * halo * amt * 0.36 * variation;
    C += mix(uBreakHot, vec3(1.0, 0.96, 0.83), 0.35)
       * (gleam * filament * 0.48 + hotCore * 0.52) * amt;
    float lit = clamp(shoulder + halo + hotCore, 0.0, 1.0);
    /* Keep the seam visible where the casing has fractional coverage. */
    A = max(A, min(lit * amt * 1.10, 1.0));
  }

  /* ── Dying ─────────────────────────────────────────────────────────────
     PF2e's dying ticker. The fill above is already the dying gauge — the host
     hands uFrac the dying value over its track, and the edge is the same straight
     line — so this block only adds what says *dying*: the initiative tracker's
     corruption veins, from the same field in core/fx-glsl.mjs; a heartbeat that
     quickens with the dying level; the share of the track doomed has taken,
     hatched at the far end so the table can see why death comes sooner; and the
     words, DYING and its value, running right to left across the whole bar.

     Over the liquid the veins, the beat and each letter's rim only add light, and
     only to a tint (DYING_PEAK). The letters themselves are cut dark into the
     liquid — they are type laid into the instrument, as the dividers are, not
     liquid — and lit orchid in the empty trough, so the fill's edge splits a
     letter as it passes. The doomed zone is not liquid either: the fill can never
     reach it. uDying arrives 0 on the rails and on every living bar, so none of
     this is paid there; the host also zeroes uBreak while dying, because dying
     outranks a broken guard. */
  float dyHeart = 0.0;
  if (uDying > 0.001) {
    float lv = clamp(uDyingLevel, 0.0, ${(DYING_BEATS.length - 1).toFixed(1)});
    dyHeart = (${DYING_HEART}) * uDyingPulse;
    vec2 flowA = vec2(cos(dyPhase(2.0)), sin(dyPhase(2.0))) * DYING_ORBIT;
    vec2 flowB = vec2(5.2, 0.0) + vec2(sin(dyPhase(3.0)), cos(dyPhase(3.0))) * DYING_ORBIT;
    vec2 vein = gluDyingField(p * DYING_DENSE, flowA, flowB);
    float amt = uDying * mBody;

    float slotN = max(uDyingSlots, 1.0);
    float deadX = mix(fx0, fx1, clamp((slotN - uDyingDead) / slotN, 0.0, 1.0));
    float mDead = mFillA * step(0.5, uDyingDead)
                * rbEdge(deadX - px * 0.5, deadX + px * 0.5, p.x) * (1.0 - mFill);
    /* Doomed's share, hatched: a dull plum plate crossed by hairlines at 45°.
       Each line is sized in device pixels alone — a world-sized width is two
       pixels on a HiDPI display and a fraction of one on an ordinary one, and
       nothing gates it — on a pitch that scales with the bar and is floored at
       four device pixels, so it can never close up into a flat plate. */
    float hatchP = max(DYING_HATCH, px * 4.0);
    float hatchD = abs(fract((p.x - p.y) / hatchP) - 0.5) * hatchP * 0.7071068;
    float hatchW = px * 0.9;
    float hatch = 1.0 - smoothstep(hatchW * 0.5, hatchW * 0.5 + px, hatchD);
    C = mix(C, mix(troughCol, uDyingCol * 0.42, 0.62), mDead * uDying);
    C += uDyingCol * hatch * mDead * uDying * 0.55;

    /* Over the liquid the veins and the heartbeat lighten towards a tint of the
       gauge's own orchid (DYING_PEAK), never towards the near-white hot orchid
       and never by adding light: the heartbeat loops for as long as the
       creature is dying, so its peak is the resting look, and it stays a
       lighter orchid. Out in the trough and on the frame they add light. */
    C = rbLighten(C, mix(base, uDyingHot, DYING_PEAK_VEIN_TINT), vein.x * mFill * amt * DYING_PEAK_VEIN);
    C += uDyingCol * (vein.x * 0.65 + vein.y * 0.12) * mTrough * (1.0 - mFill) * (1.0 - mDead) * amt * 0.40;

    C = rbLighten(C, mix(base, uDyingHot, DYING_PEAK_BEAT_TINT), dyHeart * mFill * amt * DYING_PEAK_BEAT);
    C += uDyingCol * dyHeart * mStroke * amt * 0.65;

    /* The words. One repetition of the strip spans TICKER_BAND of the bar's
       height and its own aspect times that along it; REPEAT wraps it, so the whole
       scroll is one offset, uTickerX, kept inside a single repetition so it never
       loses precision. The text enters from the right edge as dying lands
       (uTickerIn) and goes out as the flatline takes the bar. */
    float tv = 0.5 - p.y / TICKER_BAND;
    float tBand = step(0.0, tv) * step(tv, 1.0);
    float tPeriod = TICKER_BAND * max(uTickerAspect, 0.001);
    float tU = (p.x - fx0 + uTickerX) / tPeriod;
    vec4 word = texture2D(uTickerTex, vec2(tU, clamp(tv, 0.0, 1.0)));
    /* Still (motion "none"), one repetition only — the one the bar's centre falls
       in — so "DYING 2" sits alone in the middle rather than between two cut-off
       copies. The mask reads floor() of the coordinate, never the texture lookup,
       so the lookup's derivatives stay continuous. */
    float tOne = 1.0 - uTickerStill * step(0.5, abs(floor(tU) - floor((uTickerX - fx0) / tPeriod)));
    float tIn = tBand * tOne * rbEdge(fx1 - uTickerIn, fx1 - uTickerIn + 0.12, p.x)
              * amt * (1.0 - smoothstep(0.0, DEAD_LINE_FROM, uDead));
    float ink = word.g * tIn;
    C = rbLighten(C, mix(base, uDyingHot, DYING_PEAK_RIM_TINT), word.r * tIn * mFill * DYING_PEAK_RIM);
    C = mix(C, uDyingCol * 0.10 + INK0, ink * mFill * 0.94);
    /* The same lit orchid over the empty trough and the doomed plate alike: a
       dimmer letter over the hatch lost its word exactly where the table is
       reading why death comes sooner. */
    C = mix(C, mix(uDyingCol, uDyingHot, 0.20), ink * mTrough * (1.0 - mFill) * 0.90);
  }

  /* ── Dead ──────────────────────────────────────────────────────────────
     The flatline. The model has already drained the fill (uFrac glides to 0 over
     deadDrainMs — a length change, so the edge stays the straight line at the
     value), so this block draws what is left once the liquid has run out: the
     orchid and the veins go out of the trough, the frame cools to steel, one
     steel hairline draws across the empty trough from left to right, and DEAD
     comes up in steel in the middle of it. Nothing on a dead bar moves once it
     has landed, and nothing on it has a hue.

     The line is a hairline, sized in device pixels alone, and its gap stops short
     of the letters. uDead arrives 0 on the rails and on every living bar. */
  if (uDead > 0.001) {
    float dAmt = uDead * mBody;
    vec3 deadStroke = mix(FRAME * 0.60, uSteel * 0.60, smoothstep(-0.75, 0.92, hb));
    C = mix(C, deadStroke, mStroke * dAmt);
    C = mix(C, troughCol, mTrough * (1.0 - mFill) * dAmt);

    float lineX = mix(fx0, fx1, smoothstep(DEAD_LINE_FROM, DEAD_LINE_TO, uDead));
    float dw = DEAD_BAND * max(uDeadAspect, 0.001);
    float gapX = dw * 0.5 + DEAD_GAP;
    float lineW = px * 0.9;
    float line = (1.0 - smoothstep(lineW * 0.5, lineW * 0.5 + px, abs(p.y)))
               * rbEdge(lineX + px * 0.5, lineX - px * 0.5, p.x)
               * rbEdge(gapX, gapX + px, abs(p.x))
               * step(DEAD_LINE_FROM, uDead) * mTrough * (1.0 - mFill);
    C += uSteel * line * 0.85;

    vec2 du = vec2(p.x / dw + 0.5, 0.5 - p.y / DEAD_BAND);
    float dBox = step(0.0, du.x) * step(du.x, 1.0) * step(0.0, du.y) * step(du.y, 1.0);
    vec4 stamp = texture2D(uDeadTex, clamp(du, 0.0, 1.0));
    /* Off the liquid: a revival glides the fill back while DEAD is still fading
       out, and its dark outline must not cut into what returns. */
    float dIn = smoothstep(DEAD_TEXT_FROM, DEAD_TEXT_TO, uDead) * dBox * mBody * (1.0 - mFill);
    C = mix(C, INK0, stamp.r * dIn);
    C = mix(C, uSteel, stamp.g * dIn);
  }

  /* ── Impact ────────────────────────────────────────────────────────────
     A bar that only changes length reports a number; the hit has to *land*.
     The envelope decays 1 → 0, so the reaction grows as its amplitude falls,
     centred on where the value was when it changed. Pure added light, and
     written above 1.0 on purpose: the bright-pass downstream keeps only what
     exceeds it. */
/*__IMPACT__*/
  /* The flare sits at the wound, and *only* at the wound: a full-quad whiteout
     held through the hitstop buries the readout and the trail exactly when they
     are the two things worth looking at. */
  C += vec3(1.0, 0.92, 0.86) * uFlash * 1.25 * rbGauss(p.x - fillX, 0.060) * mFillA;

  /* The chrome breathes on the same slow clock as the fill. Two red pulses at
     different rates read as two unrelated warnings rather than as one state. */
  C = mix(C, ALARM, mStroke * uLow * (0.28 + 0.52 * breathe));
  C = mix(C, vec3(1.0), uFlash * 0.06);

  /* Keep every full-height division legible. A single small pointer
     at the edge stays readable when a gap coincides with the value. */
  C = mix(C, INK0, (1.0 - segMask) * mFillA);
  if (lifted > 0.001) {
    /* Paired end stops and inlaid indices. Resolve the fine engraving
       only at a scale where each notch owns at least a device pixel. */
    float clear = lifted * (1.0 - uBreak);
    float detail = smoothstep(15.0, 34.0, 1.0 / px);
    float shoulder = bb.x - abs(p.x);
    float ends = rbCover(shoulder - min(span * 0.09, 0.30)) * mStroke * clear;
    C = mix(C, mix(PAPER, base, 0.46), ends);
    float hilt = abs(shoulder - 0.16 + scaleY * 0.4663);
    float tooth = rbCover(abs(mod(hilt + 0.033, 0.066) - 0.033) - 0.017);
    float heel = tooth * rbCover(hilt - 0.088) * rbCover(abs(scaleY + 0.038) - 0.029)
               * detail * clear;
    C = mix(C, STEEL, heel);
    A = max(A, heel);
    C = mix(C, mix(STEEL, PAPER, 0.24), tickMark);
    A = max(A, tickMark);
    /* The engraved recess exists only in the empty part of the track.
       Over liquid the glyph outline supplies contrast without concealing
       the measured edge, temporary health, a chip or a sealed span. */
    if (uReadout > 0.0) {
      float notch = b.x - min(uReadout + 0.08, uAspect) - p.x + p.y * 0.4663;
      float well = mTrough * (1.0 - max(mFill, mGhost)) * (1.0 - mTempArea)
                 * (1.0 - step(0.0001, 1.0 - uCeil)) * clear;
      float cap = rbCover(notch) * well;
      float wing = rbCover(abs(notch - 0.084) - 0.019) * well;
      float hatch = rbCover(abs(mod(notch + p.y, 0.050) - 0.025) - 0.011)
                  * rbCover(abs(notch + 0.105) - 0.086) * detail;
      float rim = rbCover(-notch - max(px, 0.029));
      vec3 plaque = mix(INK0, base, 0.07 + 0.08 * p.y + 0.13 * injury + 0.17 * hatch);
      C = mix(C, plaque, cap);
      C = mix(C, base, max(wing, cap * rim * 0.85));
    }
    /* The hit line breaks at the old value. Two oblique cuts fan out,
       a second hairline catches up and the white centre dies away. A
       heal draws them inward. Use only the host's impact and spark budget.
       No loop, ticker or texture is needed for the wake. */
    if (uHit * uSpark * clear > 0.001) {
      float age = 1.0 - uHit;
      float travel = mix(age, 1.0 - age, uHeal);
      float origin = mix(fx0, fx1, uHitX);
      float above = p.y - bb.y + 0.19 * step(0.0001, uReadout);
      float side = abs(p.x - origin - above * 0.4663);
      float burst = abs(side - travel * 0.54);
      float distal = abs(side - travel * 0.93);
      float knife = rbCover(burst - max(0.022, px))
                  * rbCover(abs(above - 0.035) - 0.39 * uHit);
      float wakeLine = rbCover(abs(above - 0.064) - max(px * 0.61, 0.012))
                  * rbCover(distal - 0.18 * uHit);
      float satellite = rbCover(distal + abs(above - 0.10 - age * 0.13) - 0.047);
      float flare = max(knife, max(wakeLine, satellite)) * clear * uSpark * min(1.0, uHit * 2.6);
      if (uReadout > 0.0) flare *= mBody * (1.0 - smoothstep(b.x - uReadout - 0.13, b.x - uReadout, p.x));
      vec3 ray = mix(mix(ALARM, base, uHeal), PAPER, 0.52 + 0.45 * uHit);
      C += ray * flare * 1.14;
      A = max(A, flare);
    }
    float ordinary = clear * (1.0 - step(0.9999, uFrac));
    float pointerSize = clamp(px * 1.7, 0.065, 0.105) + uHit * 0.05;
    float pointer = abs(p.x - fillX) + abs(p.y - bb.y) - pointerSize;
    float outline = rbCover(pointer - px) * ordinary;
    C = mix(C, INK0, outline);
    C = mix(C, PAPER, rbCover(pointer) * ordinary);
    /* An inlaid centre resolves on zoom. The tiny mark remains solid. */
    C = mix(C, base, rbCover(pointer + pointerSize * 0.56) * ordinary * detail);
    A = max(A, outline);
  }
  vec3 outC = C * A * mix(0.80, 1.0, hero);
  float outA = A * mix(0.80, 1.0, hero);

  /* ── Bloom ─────────────────────────────────────────────────────────────
     Added after the premultiply, so it is light spilling past the body rather
     than a translucent shape drawn beside it. */
  float outside = max(dBody, 0.0);

  /* Every falloff below is exp(-outside/k), which is 1.0 everywhere *inside*
     the body — so without this gate the bloom floods the bar rather than
     spilling past it. */
  float outMask = smoothstep(0.0, max(px * 1.6, 0.012), dBody);

  /* A floor only. The separable-blur pass downstream is the real bloom; what
     stays here is the contact light immediately against the body, and only
     while it means something: a heal's bloom at the edge, and the low-health
     breath. At rest a bar casts nothing (Ink and Signal's No Glow Rule): twenty
     tokens are twenty readings, not twenty coloured smears. */
  /* Both terms are zero at rest, which is nearly every bar on the map, so the
     uniform branch skips the three exps for the whole quad. */
  if (uBloom + uLow > 0.0) {
    vec3 glowCol = mix(base, ALARM, uLow * 0.85);
    float glow = exp(-outside / 0.045) * exp(-abs(p.x - fillX) / 0.14) * 0.9 * uBloom;
    glow += exp(-outside / 0.050) * uLow * (0.30 + 0.70 * breathe) * 0.55 * hero;
    /* A dead bar casts nothing: the liquid that lit it has run out. */
    glow *= outMask * mix(0.45, 1.0, hero) * (1.0 - uDead * hero);
    outC += glowCol * glow * 0.75;
    outA += glow * 0.26;
  }
  /* The heartbeat carries past the body too, in orchid. */
  float dyHalo = exp(-outside / 0.060) * outMask * dyHeart * uDying;
  outC += uDyingCol * dyHalo * 0.50;
  outA += dyHalo * 0.18;

  /* ── Fade ──────────────────────────────────────────────────────────────
     A bar appearing or a hover letting go is a plain fade, applied last to the
     finished pixel and its bloom floor so nothing the bar draws can arrive ahead
     of it or linger after it. At rest it is 1 and this branch is skipped. */
  if (uFade < 0.999) {
    outC *= uFade;
    outA *= uFade;
  }

  gl_FragColor = vec4(outC, clamp(outA, 0.0, 1.0));
}
`;

const built = new Map();

/**
 * The fragment shader for one liquid. Unknown names fall back to the default
 * rather than throwing: a world setting edited by hand must degrade to ink, not
 * to a canvas with no bars.
 */
export function fragmentShader(liquid = DEFAULT_LIQUID) {
  const key = LIQUIDS.includes(liquid) ? liquid : DEFAULT_LIQUID;
  if (built.has(key)) return built.get(key);
  const chunk = LIQUID_CHUNKS[key];
  const src = HEAD + chunk.functions + MAIN
    .replace("/*__FILL__*/", chunk.fill)
    .replace("/*__WAVE__*/", chunk.wave)
    .replace("/*__IMPACT__*/", chunk.impact);
  built.set(key, src);
  return src;
}

/** Every variant, keyed by liquid — what the check tool and the preview compile. */
export const FRAGMENT_SHADERS = Object.freeze(Object.fromEntries(LIQUIDS.map((l) => [l, fragmentShader(l)])));

/** The default liquid's program, under the name the feature has always used. */
export const FRAGMENT_SHADER = FRAGMENT_SHADERS[DEFAULT_LIQUID];
