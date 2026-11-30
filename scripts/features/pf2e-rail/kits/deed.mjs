/**
 * PF2e HUD — class kits, One Shot, One Kill's hero beat (draft, rework).
 *
 * At rest the deed is a readout: one slab on the gauge, topped on the 115°
 * cut, tone while armed (kits/view.mjs DEED). The moment it is SPENT (a
 * Strike's damage that carried `one-shot-one-kill` has landed, kits/act.mjs
 * the watcher, after the dice) is the rarest thing Aaron's kit does, so it is
 * the kit's hero beat. RULES §12 retired the poster (two shouted lines on a
 * band): the hero is the KILL CARD (kits/view.mjs KILLCARD), the mark card
 * grown into a scope view for one splash length. The reticle is already on
 * the face; the breath is held, the card goes still, the shot crosses it as
 * a tracer (kits/scope.mjs, WebGL, a CSS line where it cannot play) and lands
 * on the face; the corners kick and settle, the damage the hit dealt rolls up
 * in the rail's numerals beside the deed's name in the rail's own type, and
 * the card folds down into the deed's press, which goes hollow (`cut`).
 *
 * It plays on the owner's own rail only (never the stream login: the watcher
 * is not wired there), from PF2e's answer, never from a diff: a deed put
 * away by hand is the gauge's small cut.
 *
 * One table, read by the stylesheet (its keyframes stop on these fractions;
 * the kits check holds them together), the scope and the host:
 *
 *   rise    the card has risen out of the gauge, the face in soft focus
 *   still   the focus has pulled: the breath is held, nothing moves
 *   shot    the tracer leaves the card's edge
 *   impact  it lands on the face: the flash, the kick
 *   tally   the damage has rolled up
 *   fold    it all folds down into the deed's press
 *
 * Pure.
 */
export const DEED_HERO = Object.freeze({ length: "--gl-d-splash", fallback: 720, rise: 0.14, still: 0.3, shot: 0.36, impact: 0.42, tally: 0.6, fold: 0.84 });

/** The damage the hit dealt, from the damage message as this viewer may see
 *  it: a whole number, or null when the message carries none. */
export function deedDamage(message) {
  const r = message?.rolls?.[0];
  const n = Number(r?.total);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

/** The deed's own share of the hit, as the dice it added: PF2e writes the
 *  precision dice into the damage formula flavoured `[precision]` (`1d6`,
 *  or `2d6` where they add up), the card's small note beside the total.
 *  Null when the formula carries none. */
export function deedPrecision(message) {
  const f = message?.rolls?.[0]?.formula;
  if (typeof f !== "string") return null;
  const by = new Map();
  for (const [, n, d] of f.matchAll(/(\d*)d(\d+)\s*\[precision\]/gi)) by.set(d, (by.get(d) ?? 0) + (Number(n) || 1));
  return by.size ? [...by].map(([d, n]) => `${n}d${d}`).join(" + ") : null;
}

/** The token the hit landed on, from PF2e's context (its uuid), or null. */
export function deedTarget(message) {
  const tg = message?.flags?.pf2e?.context?.target;
  return typeof tg?.token === "string" ? tg.token : null;
}
