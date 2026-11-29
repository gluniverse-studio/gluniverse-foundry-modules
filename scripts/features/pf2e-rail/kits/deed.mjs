/**
 * PF2e HUD — class kits, One Shot, One Kill's hero beat (draft).
 *
 * At rest the deed is a readout: one slab on the gauge, topped on the 115°
 * cut, tone while armed (kits/view.mjs DEED). The moment it is SPENT (a
 * Strike's damage that carried `one-shot-one-kill` has landed, kits/act.mjs
 * the watcher, after the dice) is the rarest thing Aaron's kit does, so it is
 * the kit's hero beat (RULES §11): for one splash length the slab breaks out
 * of the rail, scaled up on a band of ink cut on the 115° cut, is sliced
 * along its own cut, its top thrown off, the deed's second line stamped, and
 * then the whole folds back down into the press it lands as. Slabs, the cut,
 * type and tone: no weapon, no shot, no muzzle, no scope.
 *
 * It plays on the owner's own rail only (never the stream login: the watcher
 * is not wired there), from PF2e's answer, never from a diff: a deed put
 * away by hand is the gauge's small cut.
 *
 * One table, read by the stylesheet (its keyframes stop on these fractions;
 * the kits check holds them together), the sounds and the host:
 *
 *   slam   the slab and the band come in and land
 *   slash  the hairline crosses the slab on the cut
 *   split  the top is thrown, the shards and the ring go out
 *   stamp  the deed's second line stamps on the band
 *   fold   it all folds back into the press
 *
 * Pure.
 */
export const DEED_HERO = Object.freeze({ length: "--gl-d-splash", fallback: 720, slam: 0.16, slash: 0.34, split: 0.42, stamp: 0.56, fold: 0.8 });

/** The deed's two lines, from its label ("One Shot, One Kill"). */
export function deedLines(label) {
  const parts = String(label ?? "").split(/\s*,\s*/).filter(Boolean);
  return parts.length >= 2 ? [parts[0], parts.slice(1).join(", ")] : [parts[0] ?? "", ""];
}
