/**
 * PF2e HUD — class kits, Panache: the gauge's moments and their timing.
 *
 * At rest Panache is a HUD readout, never a prop (the owner, 2026-11-30,
 * RULES 10): the flame press, Precise Strike's numeral, the finishers' count.
 * The moment PF2e answers, the instrument itself transforms (RULES 12, which
 * replaced the stamped type slabs of RULES 11): the flame is the fencer's
 * light, so a bravado that lands draws a flourish in it, a blade's arc that
 * curls into the press and lights it, and the gauge lifts a card off its own
 * top edge saying what the flame gives (Precise Strike, the finisher's dice)
 * before folding back into the readout it lands as. A finisher that hits is a
 * lunge: the flame is drawn out of the press into a line along the rail, the
 * finisher's card is written along it, the tip strikes, and the cut slices
 * the card in two as Panache is spent. A miss lunges short and the light
 * falls away. A stoke, a miss and a guttering flame stay on the gauge.
 *
 * Stated here once, because three files have to agree: when each step of a
 * moment lands, as fractions of one length (a motion token, so the tier
 * scales it). The stylesheet plays the gauge's and the card's parts from
 * these fractions (kits/flame.mjs writes them as `--gph-p<step>`), the
 * flame's shader is driven from `flameFrame`, and kits/moments.mjs times the
 * sounds from the same rows.
 *
 * Pure.
 */

/**
 * One row per moment. `length` is the token the moment is read from; the
 * rest are fractions of it.
 *
 *   strike    the press dips: the answer is felt before it is seen
 *   arc       the flourish: a blade of light drawn over the press
 *   catch     the flourish curls into the wick, which takes; the slab fills
 *   lift      (card) the gauge lifts its card off its top edge
 *   glint     a light runs the gauge's top edge, press to end
 *   push      the full flame's one push
 *   stoke     the stub fills to the whole slab
 *   flare     the flame jets in the press (a finisher)
 *   thrust    the lunge: the flame drawn out along the rail
 *   hit       the tip strikes (a finisher that hits)
 *   falter    the tip falls short and the light falls away (a miss)
 *   snuff     the cut wipes the slab out (and slices the finisher's card)
 *   collapse  (card) the card folds back into the gauge
 *   land      the gauge is at rest in its new state
 */
export const PANACHE_BEATS = Object.freeze({
  full: Object.freeze({ length: "--gl-d-splash", fallback: 720, strike: 0, arc: 0.04, catch: 0.34, lift: 0.36, glint: 0.4, push: 0.44, collapse: 0.76, land: 0.94 }),
  brief: Object.freeze({ length: "--gl-d-reveal", fallback: 620, strike: 0, arc: 0.04, catch: 0.38, lift: 0.4, collapse: 0.72, land: 0.94 }),
  stoke: Object.freeze({ length: "--gl-d-move", fallback: 420, stoke: 0, land: 0.9 }),
  release: Object.freeze({ length: "--gl-d-slow", fallback: 920, flare: 0, thrust: 0.14, hit: 0.3, snuff: 0.56, collapse: 0.74, land: 0.92 }),
  lost: Object.freeze({ length: "--gl-d-reveal", fallback: 620, thrust: 0.06, falter: 0.3, snuff: 0.44, land: 0.9 }),
  gutter: Object.freeze({ length: "--gl-d-move", fallback: 420, snuff: 0.2, land: 0.9 }),
});
export const PANACHE_KINDS = Object.freeze(Object.keys(PANACHE_BEATS));
/** The moments that lift a card off the gauge; the rest stay on it. */
export const HERO_KINDS = Object.freeze(PANACHE_KINDS.filter((k) => "collapse" in PANACHE_BEATS[k]));
/** How far each lunge reaches along its line: a miss falls short. */
export const LUNGE_REACH = Object.freeze({ release: 1, lost: 0.42 });

/** The sounds of one moment, as `[sound, at]` (fractions of its length). */
export function panacheCues(kind) {
  const b = PANACHE_BEATS[kind];
  if (!b) return [];
  switch (kind) {
    case "full": return [["strike", b.strike], ["catch", b.catch], ["panache-stamp", b.lift]];
    case "brief": return [["strike", b.strike], ["catch-low", b.catch]];
    case "stoke": return [["stoke", b.stoke]];
    case "release": return [["flare", b.flare], ["finisher", b.thrust], ["snuff", b.snuff]];
    case "lost": return [["finisher", b.thrust], ["snuff", b.snuff]];
    case "gutter": return [["gutter", 0]];
  }
  return [];
}

/** Which moment a kit beat is. `cause` is the spend's (see `spendCause`):
 *  a critical miss (`fumble`) lunges short like any miss. */
export function panacheKind(beat, kit, cause = "gutter") {
  if (beat === "ignite") return kit?.brief ? "brief" : "full";
  if (beat === "stoke") return "stoke";
  if (beat === "spend") return cause === "fumble" ? "lost" : ["release", "lost"].includes(cause) ? cause : "gutter";
  return null;
}

/**
 * What a miss still deals, as the dice the ½ is of (`"3d6"`), or null: only
 * a plain failure (`cause` "lost", never a critical failure, `fumble`) with
 * a finisher armed in `was` (the kit before the spend) whose rules deal half
 * Precise Strike on a miss (kits/read.mjs `half`: Confident Finisher).
 */
export function grazeOf(was, cause) {
  if (cause !== "lost" || !was?.precise) return null;
  const armed = (was.finisher?.list ?? []).find((x) => x.armed);
  return armed?.half ? `${was.precise}d6` : null;
}

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const bump = (a, peak, b, x) => (x <= a || x >= b ? 0 : x < peak ? smooth(a, peak, x) : 1 - smooth(peak, b, x));
/** Time through a span, unclamped past its end (embers live on after it); -1 before it. */
const span = (a, b, k) => (k < a ? -1 : (k - a) / (b - a));

/**
 * The flame's state at `k` (0..1) through a moment, as the shader is handed
 * it each frame (and a still is drawn from).
 *
 *   lit      how much flame stands on the glyph's wick (0 none)
 *   tall     0 the brief flame, 1 full
 *   push     the full flame's one push
 *   flare    the jet of a finisher, held in the press
 *   cut      the snuffing cut coming down across the flame: 0 clear, 1 through
 *   smoke    the thread after it: 0 none, then 0..1
 *   arc      the flourish's clock: -1 none, 1 when its head reaches the wick,
 *            past 1 while it folds into the wick and its embers fall
 *   arcSize  the flourish's size: a full bravado's sweep, a failed one's flick
 *   bloom    -1 none, 0..1 the light of the wick taking
 *   lunge    the lunge's clock: -1 none, 1 when the tip strikes (or falters)
 *   reach    how far along its line the lunge gets (LUNGE_REACH)
 *   retract  0..1 the line drawing back into its tip after the strike
 *   droop    0..1 a falling-short tip sagging and fading
 *   glint    -1 none, 0..1 the strike's star and ring at the tip
 */
export function flameFrame(kind, k) {
  const b = PANACHE_BEATS[kind];
  const f = { lit: 0, tall: 1, push: 0, flare: 0, cut: 0, smoke: 0, arc: -1, arcSize: 1, bloom: -1, lunge: -1, reach: 0, retract: 0, droop: 0, glint: -1 };
  if (!b) return f;
  k = clamp(k);
  if (kind === "full" || kind === "brief") {
    f.tall = kind === "full" ? 1 : 0;
    f.arcSize = kind === "full" ? 1 : 0.56;
    f.arc = span(b.arc, b.catch, k);
    f.lit = (kind === "full" ? 1 : 0.8) * smooth(b.catch - 0.02, b.catch + 0.05, k);
    if (k >= b.catch && k < b.catch + 0.2) f.bloom = (k - b.catch) / 0.2;
    if (kind === "full") f.push = bump(b.push - 0.08, b.push, b.push + 0.16, k);
  } else if (kind === "stoke") {
    f.lit = 1;
    f.tall = smooth(b.stoke, b.stoke + 0.5, k);
    f.push = bump(b.stoke + 0.3, b.stoke + 0.5, b.stoke + 0.75, k) * 0.6;
  } else {
    f.lit = kind === "gutter" ? 0.8 : 1;
    f.tall = kind === "gutter" ? 0 : 1;
    if (kind === "release" || kind === "lost") {
      const end = kind === "release" ? b.hit : b.falter;
      f.lunge = span(b.thrust, end, k);
      f.reach = LUNGE_REACH[kind];
      /* the jet holds near its peak from the press to the cut (a hit only) */
      if (kind === "release") {
        f.flare = k >= b.snuff ? 0 : Math.min(smooth(b.flare, b.flare + 0.1, k), 1 - smooth(b.snuff - 0.1, b.snuff, k));
        f.retract = smooth(b.hit + 0.06, b.snuff + 0.04, k);
        if (k >= b.hit && k < b.hit + 0.26) f.glint = (k - b.hit) / 0.26;
      } else {
        f.droop = smooth(b.falter - 0.06, b.snuff + 0.16, k);
        f.retract = smooth(b.falter + 0.04, b.snuff + 0.3, k);
      }
    }
    f.cut = smooth(b.snuff - 0.06, b.snuff + 0.06, k);
    f.smoke = k > b.snuff ? clamp((k - b.snuff) / (1 - b.snuff)) : 0;
  }
  return f;
}

/**
 * Why Panache went out, read from the finisher's own chat message, which
 * every client already holds: `release` a finisher's damage was rolled,
 * `lost` its attack failed, `fumble` it critically failed, else `gutter` (the brief flame expired, or the
 * effect was removed; also an attack whose degree `degreeShown` hides). `messages` are the latest chat messages, newest last;
 * `actorId` the character; only a message from the last `within` ms counts.
 */
export function spendCause(messages, actorId, { now = Date.now(), within = 20000, visible = () => true, degreeShown = () => true } = {}) {
  const list = Array.isArray(messages) ? messages : [];
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i];
    const ts = +(m?.timestamp ?? 0);
    if (ts && now - ts > within) break;
    const ctx = m?.flags?.pf2e?.context;
    if (!ctx || (m?.speaker?.actor ?? m?.actor?.id) !== actorId) continue;
    if (!isFinisher(ctx)) continue;
    /* the finisher that spent it, if this viewer may not see it, says nothing */
    if (!visible(m)) return "gutter";
    if (ctx.type === "damage-roll") return "release";
    /* a miss and a critical miss draw differently (the ½): neither is read
       from a roll whose degree this viewer is not shown */
    if (ctx.type === "attack-roll" && !degreeShown(m)) return "gutter";
    if (ctx.type === "attack-roll" && ctx.outcome === "failure") return "lost";
    if (ctx.type === "attack-roll" && ctx.outcome === "criticalFailure") return "fumble";
  }
  return "gutter";
}

/** A Strike's attack or damage carrying the finisher trait or toggle (the
 *  toggle is an `all` option, so it rides every roll while armed). */
export function isFinisher(ctx) {
  const strike = ctx?.type === "attack-roll" || (ctx?.type === "damage-roll" && (ctx.domains ?? []).includes("strike-damage"));
  if (!strike) return false;
  const traits = new Set((ctx.traits ?? []).map((x) => (typeof x === "string" ? x : x?.name)));
  for (const o of ctx.options ?? []) { const m = /^(?:item:)?trait:(.+)$/.exec(o); if (m) traits.add(m[1]); }
  return traits.has("finisher") || (ctx.options ?? []).some((o) => o === "finisher" || String(o).startsWith("finisher:"));
}
