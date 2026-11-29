/**
 * PF2e HUD — class kits, Panache: the gauge's moments and their timing.
 *
 * At rest Panache is a HUD readout, never a prop (the owner, 2026-11-30,
 * RULES 10): the gauge's own parts. The moment PF2e answers is a hero beat
 * (RULES 11): for under a second it breaks out of the rail as the gauge's
 * parts scaled up (a type slab stamped on the cut, a rolling numeral, a
 * tone slash, the flame at size) and collapses back into the readout it
 * lands as. Scaled to the moment: a finisher that hits is the biggest beat,
 * Panache catching full a medium one, the brief flame a small one, and a
 * stoke, a miss or a flame guttering out stay on the gauge.
 *
 * On the gauge: the flame press is a slab that fills on the 115°
 * cut when Panache lights (a stub of it for the failed bravado's brief
 * flame, with a tag stamped on it), Precise Strike's numeral rolls in, and
 * a finisher wipes the slab back out on the same cut. The one effect is the
 * flame (kits/flame.mjs): the size of the glyph inside the press, and at size
 * over a hero beat.
 *
 * Stated here once, because three files have to agree: when each step of a
 * moment lands, as fractions of one length (a motion token, so the tier
 * scales it). The stylesheet plays the gauge's parts from these fractions
 * (kits/flame.mjs writes them on the gauge as `--gph-p<step>`), the flame's
 * shader is driven from `flameFrame`, and kits/moments.mjs times the sounds
 * from the same rows.
 *
 * Pure.
 */

/**
 * One row per moment. `length` is the token the moment is read from; the
 * rest are fractions of it.
 *
 *   strike    a hairline runs the press on the cut toward the glyph
 *   catch     the wick takes: the slab fills (or its stub), the numeral rolls in
 *   slash     (hero) a tone slash crosses the rail on the cut; the flame's
 *             tongue leaves the gauge for the stamp
 *   stamp     (hero) the type slab stamps above the gauge, the big numeral rolls
 *   push      the full flame's one push
 *   stoke     the stub fills to the whole slab
 *   flare     the flame jets (a finisher landed)
 *   snuff     the cut wipes the slab out and takes the flame with it
 *   collapse  (hero) the hero shrinks back into the gauge
 *   land      the gauge is at rest in its new state
 */
export const PANACHE_BEATS = Object.freeze({
  full: Object.freeze({ length: "--gl-d-splash", fallback: 720, strike: 0, catch: 0.28, stamp: 0.3, push: 0.42, collapse: 0.62, land: 0.92 }),
  brief: Object.freeze({ length: "--gl-d-reveal", fallback: 620, strike: 0, catch: 0.34, stamp: 0.38, collapse: 0.64, land: 0.92 }),
  stoke: Object.freeze({ length: "--gl-d-move", fallback: 420, stoke: 0, land: 0.9 }),
  release: Object.freeze({ length: "--gl-d-slow", fallback: 920, flare: 0, slash: 0.14, stamp: 0.24, snuff: 0.5, collapse: 0.66, land: 0.9 }),
  lost: Object.freeze({ length: "--gl-d-move", fallback: 420, snuff: 0.1, land: 0.9 }),
  gutter: Object.freeze({ length: "--gl-d-move", fallback: 420, snuff: 0.2, land: 0.9 }),
});
export const PANACHE_KINDS = Object.freeze(Object.keys(PANACHE_BEATS));
/** The moments that break out of the rail; the rest stay on the gauge. */
export const HERO_KINDS = Object.freeze(PANACHE_KINDS.filter((k) => "collapse" in PANACHE_BEATS[k]));

/** The sounds of one moment, as `[sound, at]` (fractions of its length). */
export function panacheCues(kind) {
  const b = PANACHE_BEATS[kind];
  if (!b) return [];
  switch (kind) {
    case "full": return [["strike", b.strike], ["catch", b.catch], ["panache-stamp", b.stamp]];
    case "brief": return [["strike", b.strike], ["catch-low", b.catch]];
    case "stoke": return [["stoke", b.stoke]];
    case "release": return [["flare", b.flare], ["finisher", b.slash], ["snuff", b.snuff]];
    case "lost": return [["snuff", b.snuff]];
    case "gutter": return [["gutter", 0]];
  }
  return [];
}

/** Which moment a kit beat is. `cause` is the spend's (see `spendCause`). */
export function panacheKind(beat, kit, cause = "gutter") {
  if (beat === "ignite") return kit?.brief ? "brief" : "full";
  if (beat === "stoke") return "stoke";
  if (beat === "spend") return ["release", "lost"].includes(cause) ? cause : "gutter";
  return null;
}

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const bump = (a, peak, b, x) => (x <= a || x >= b ? 0 : x < peak ? smooth(a, peak, x) : 1 - smooth(peak, b, x));

/**
 * The flame's state at `k` (0..1) through a moment, as the shader is handed
 * it each frame (and a still is drawn from).
 *
 *   lit    how much flame stands on the glyph's wick (0 none)
 *   tall   0 the brief flame, 1 full
 *   push   the full flame's one push
 *   flare  the jet of a landed finisher
 *   cut    the snuffing cut coming down across the flame: 0 clear, 1 through
 *   smoke  the thread after it: 0 none, then 0..1
 *   sweep  the striking hairline: -1 none, 0..1 its run to the wick
 *
 * The hero's flame (the glyph's flame at size, above the gauge):
 *   big     how much of it stands at the stamp
 *   home    0 at the stamp, 1 back on the glyph's wick (the collapse)
 *   bigCut  the cut through it (a finisher's flame goes out with the slab)
 *   tongue  -1 none, 0..1 the flame's tongue flying from the gauge to the stamp
 *   ring    -1 none, 0..1 the shockwave of the stamp landing
 */
export function flameFrame(kind, k) {
  const b = PANACHE_BEATS[kind];
  const f = { lit: 0, tall: 1, push: 0, flare: 0, cut: 0, smoke: 0, sweep: -1, big: 0, home: 0, bigCut: 0, tongue: -1, ring: -1 };
  if (!b) return f;
  k = clamp(k);
  if (kind === "full" || kind === "brief") {
    f.tall = kind === "full" ? 1 : 0;
    if (k < b.catch + 0.04) f.sweep = clamp((k - b.strike) / (b.catch - b.strike), 0, 1.1);
    /* the flame catches at size above the gauge, and comes home to the
       glyph's wick on the collapse; the press's own flame takes over there */
    f.big = smooth(b.catch, b.catch + 0.08, k) * (1 - smooth(b.land - 0.04, b.land, k));
    f.home = smooth(b.collapse, b.land - 0.04, k);
    f.lit = (kind === "full" ? 1 : 0.8) * smooth(b.land - 0.06, b.land, k);
    if (kind === "full") f.push = bump(b.push - 0.08, b.push, b.push + 0.16, k);
    /* the ring goes as the slab lands, after its overshoot */
    if (k >= b.stamp + 0.06 && k < b.stamp + 0.26) f.ring = (k - b.stamp - 0.06) / 0.2;
  } else if (kind === "stoke") {
    f.lit = 1;
    f.tall = smooth(b.stoke, b.stoke + 0.5, k);
    f.push = bump(b.stoke + 0.3, b.stoke + 0.5, b.stoke + 0.75, k) * 0.6;
  } else {
    f.lit = kind === "gutter" ? 0.8 : 1;
    f.tall = kind === "gutter" ? 0 : 1;
    /* the jet holds near its peak most of the way to the cut */
    if (kind === "release") {
      f.flare = k <= b.flare ? 0 : k >= b.snuff ? 0 : Math.min(smooth(b.flare, b.flare + 0.12, k), 1 - smooth(b.snuff - 0.1, b.snuff, k));
      /* the tongue leaves on the slash and lands as the stamp's flame, which
         the cut takes with the gauge's slab; the ring goes as the stamp lands */
      if (k >= b.slash && k < b.stamp + 0.04) f.tongue = Math.min(1, (k - b.slash) / (b.stamp - b.slash));
      f.big = smooth(b.stamp - 0.02, b.stamp + 0.04, k);
      f.bigCut = smooth(b.snuff - 0.04, b.snuff + 0.08, k);
      if (k >= b.stamp + 0.05 && k < b.stamp + 0.29) f.ring = (k - b.stamp - 0.05) / 0.24;
    }
    f.cut = smooth(b.snuff - 0.06, b.snuff + 0.06, k);
    f.smoke = k > b.snuff ? clamp((k - b.snuff) / (1 - b.snuff)) : 0;
  }
  return f;
}

/**
 * Why Panache went out, read from the finisher's own chat message, which
 * every client already holds: `release` a finisher's damage was rolled,
 * `lost` its attack missed, else `gutter` (the brief flame expired, or the
 * effect was removed). `messages` are the latest chat messages, newest last;
 * `actorId` the character; only a message from the last `within` ms counts.
 */
export function spendCause(messages, actorId, { now = Date.now(), within = 20000, visible = () => true } = {}) {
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
    if (ctx.type === "attack-roll" && ["failure", "criticalFailure"].includes(ctx.outcome)) return "lost";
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
