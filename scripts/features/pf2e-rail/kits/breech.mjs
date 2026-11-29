/**
 * PF2e HUD — class kits, the breech: the reload's geometry and its timing.
 *
 * The chamber's panel is a weapon's action seen from the side (kits/view.mjs
 * AMMO): a bolt, a drum of cartridges turning through the feed way, and the
 * chamber the bolt drives a round into. Two things about it are stated here
 * once, because two files have to agree on each:
 *
 *   the drum    where a cartridge stands for a turn of the drum. The view
 *               writes the pose a panel is drawn in, drive.mjs the poses it
 *               is turned through; a second formula would jump on first touch.
 *   the reload  when each step of a load lands, as fractions of one length
 *               (`RELOAD.length`, a motion token, so the tier scales it). The
 *               stylesheet plays the steps from `--gph-klock`, which drive.mjs
 *               writes from this table; kits/moments.mjs times the sounds
 *               from it and the host the breech's return to the gauge.
 *
 * Pure.
 */

/** The drum: degrees between cartridges, its radius in px, and how many
 *  kinds it takes before it closes into a ring. Fewer are a strip with ends. */
export const DRUM = Object.freeze({ step: 34, stepTight: 40, radius: 70, ring: 5 });

const stepOf = (n) => (n === DRUM.ring ? DRUM.stepTight : DRUM.step);
const wrapped = (d, n) => { const m = ((d % n) + n) % n; return m > n / 2 ? m - n : m; };

/** How many places cartridge `i` stands from the feed way when the drum is
 *  at `pos` (a real number while it turns). */
export const drumOffset = (i, pos, n) => (n >= DRUM.ring ? wrapped(i - pos, n) : i - pos);

/** The cartridge the drum at `pos` holds in the feed way. */
export function drumIndex(pos, n) {
  if (!(n > 0)) return 0;
  const r = Math.round(pos);
  return n >= DRUM.ring ? ((r % n) + n) % n : Math.max(0, Math.min(n - 1, r));
}

/** Where `pos` may rest: any whole place on a ring, an end on a strip. */
export const drumRest = (pos, n) => (n >= DRUM.ring ? Math.round(pos) : Math.max(0, Math.min(n - 1, Math.round(pos))));

/** Cartridge `i`'s pose: a row on a cylinder turning about a level axis,
 *  seen from the front. `transform` and `opacity` only. */
export function drumPose(i, pos, n) {
  const d = drumOffset(i, pos, n), deg = d * stepOf(n);
  if (Math.abs(deg) >= 90) return { d, transform: `translate3d(0, ${Math.sign(d) * DRUM.radius}px, 0) scale(0.86, 0.02)`, opacity: 0, z: 0 };
  const a = (deg * Math.PI) / 180, c = Math.cos(a);
  return {
    d, z: Math.round(c * 10), opacity: +(c ** 0.9).toFixed(3),
    transform: `translate3d(0, ${(Math.sin(a) * DRUM.radius).toFixed(1)}px, 0) scale(${(0.86 + 0.14 * c).toFixed(3)}, ${c.toFixed(3)})`,
  };
}

/**
 * The load, once PF2e has seated the round. `length` is the token one
 * length is read from; the rest are fractions of it:
 *
 *   lock   the bolt has driven the round home and its handle turns down
 *   sink   the breech starts back down into the gauge, on the lock's
 *          rebound: a locked rifle is not looked at
 *   land   the gauge has it: the slot takes the round's name
 *
 * Before any of it, on the press, the round is only PRESENTED at the
 * chamber's mouth (the `feed` stage): nothing is seated until PF2e says so,
 * and a load PF2e refuses backs out from there.
 */
export const RELOAD = Object.freeze({ length: "--gl-d-slow", fallback: 920, lock: 0.42, sink: 0.62, land: 0.9 });

/** A shot: the muzzle flashes and the action recoils at once; the casing is
 *  out, over and down on the rail's edge by `drop`, where it rings. */
export const SHOT = Object.freeze({ length: "--gl-d-slow", fallback: 920, drop: 0.62 });

/** The stages a breech is drawn in (`data-stage`); none is the open breech. */
export const STAGES = Object.freeze(["feed", "seat"]);
