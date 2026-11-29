/**
 * PF2e HUD — class kits, Panache: the gauge's moments and their timing.
 *
 * Panache is a HUD instrument, never a prop (the owner, 2026-11-30): the
 * gauge's own parts move. The flame press is a slab that fills on the 115°
 * cut when Panache lights (a stub of it for the failed bravado's brief
 * flame, with a tag stamped on it), Precise Strike's numeral rolls in, and
 * a finisher wipes the slab back out on the same cut. The one effect is a
 * flame the size of the glyph, inside the press (kits/flame.mjs), and the
 * hairline that strikes it.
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
 *   strike  a hairline runs the press on the cut toward the glyph
 *   catch   the wick takes: the slab fills (or its stub), the numeral rolls in
 *   push    the full flame's one push
 *   stoke   the stub fills to the whole slab; the brief tag lifts off
 *   flare   the flame jets once (a finisher landed)
 *   snuff   the cut wipes the slab out and takes the flame with it
 *   land    the gauge is at rest in its new state
 */
export const PANACHE_BEATS = Object.freeze({
  full: Object.freeze({ length: "--gl-d-reveal", fallback: 620, strike: 0, catch: 0.34, push: 0.46, land: 0.9 }),
  brief: Object.freeze({ length: "--gl-d-glide", fallback: 540, strike: 0, catch: 0.38, land: 0.9 }),
  stoke: Object.freeze({ length: "--gl-d-move", fallback: 420, stoke: 0, land: 0.9 }),
  release: Object.freeze({ length: "--gl-d-reveal", fallback: 620, flare: 0, snuff: 0.36, land: 0.9 }),
  lost: Object.freeze({ length: "--gl-d-move", fallback: 420, snuff: 0.1, land: 0.9 }),
  gutter: Object.freeze({ length: "--gl-d-move", fallback: 420, snuff: 0.2, land: 0.9 }),
});
export const PANACHE_KINDS = Object.freeze(Object.keys(PANACHE_BEATS));

/** The sounds of one moment, as `[sound, at]` (fractions of its length). */
export function panacheCues(kind) {
  const b = PANACHE_BEATS[kind];
  if (!b) return [];
  switch (kind) {
    case "full": return [["strike", b.strike], ["catch", b.catch]];
    case "brief": return [["strike", b.strike], ["catch-low", b.catch]];
    case "stoke": return [["stoke", b.stoke]];
    case "release": return [["flare", b.flare], ["snuff", b.snuff]];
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
 */
export function flameFrame(kind, k) {
  const b = PANACHE_BEATS[kind];
  const f = { lit: 0, tall: 1, push: 0, flare: 0, cut: 0, smoke: 0, sweep: -1 };
  if (!b) return f;
  k = clamp(k);
  if (kind === "full" || kind === "brief") {
    f.tall = kind === "full" ? 1 : 0;
    if (k < b.catch + 0.04) f.sweep = clamp((k - b.strike) / (b.catch - b.strike), 0, 1.1);
    f.lit = (kind === "full" ? 1 : 0.8) * smooth(b.catch, b.catch + 0.14, k);
    if (kind === "full") f.push = bump(b.push - 0.08, b.push, b.push + 0.16, k);
  } else if (kind === "stoke") {
    f.lit = 1;
    f.tall = smooth(b.stoke, b.stoke + 0.5, k);
    f.push = bump(b.stoke + 0.3, b.stoke + 0.5, b.stoke + 0.75, k) * 0.6;
  } else {
    f.lit = kind === "gutter" ? 0.8 : 1;
    f.tall = kind === "gutter" ? 0 : 1;
    if (kind === "release") f.flare = bump(b.flare, b.flare + 0.14, b.snuff, k);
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
export function spendCause(messages, actorId, { now = Date.now(), within = 20000 } = {}) {
  const list = Array.isArray(messages) ? messages : [];
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i];
    const ts = +(m?.timestamp ?? 0);
    if (ts && now - ts > within) break;
    const ctx = m?.flags?.pf2e?.context;
    if (!ctx || (m?.speaker?.actor ?? m?.actor?.id) !== actorId) continue;
    if (!isFinisher(ctx)) continue;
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
