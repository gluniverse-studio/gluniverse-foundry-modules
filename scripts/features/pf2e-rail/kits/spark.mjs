/**
 * PF2e HUD — class kits, the divine spark's move: its timing (draft,
 * 2026-11-30).
 *
 * The spark moves on the gauge itself, the instrument it already is: three
 * ikon presses and the spark, a diamond on the one that holds it (owner,
 * 2026-11-30: a kit is a HUD instrument, never a prop). A press on another
 * ikon PRESENTS: four corner ticks close on it, a tone hairline under it.
 * PF2e's answer commits: the diamond leaves its ikon, runs the gauge to the
 * new one, and the ticks snap one, two, three, four as it seats; the
 * once-a-round pip goes dark as it is spent. A transcendence lets the spark
 * loose: the diamond lifts out of its ikon and breathes, and the name slot
 * stamps "Move the spark".
 *
 * Stated here once, because three files have to agree on it: when each step
 * of a move lands, as fractions of one length (`SEAT.length`, a motion
 * token, so the tier scales it). The stylesheet plays the steps from
 * `--gph-kseat`; kits/moments.mjs times the sounds from it.
 *
 * Pure.
 */

/**
 * The move, once PF2e has moved the spark. `length` is the token one
 * length is read from; the rest are fractions of it:
 *
 *   lift   the old ikon's ticks have sprung and the diamond is up
 *   run    the diamond has run the gauge to the new ikon, a trail behind it
 *   claws  it drops in and the ticks snap on it, one, two, three, four; the
 *          ikon's art catches the light and the pip goes dark
 *   land   the gauge rests: the name slot reads the new ikon
 *
 * Before any of it the target is only PRESENTED (the `present` stage). A
 * move PF2e refuses, or one Shift Immanence has no use left for, springs
 * the ticks back open and the gauge says "Spent this round".
 */
export const SEAT = Object.freeze({ length: "--gl-d-slow", fallback: 920, lift: 0.14, run: 0.4, claws: 0.45, land: 0.9 });

/** The stages the gauge's ikons are drawn in (`data-stage`): `present` the
 *  ticks closed on a target, `seat` the move playing, `loose` the spark
 *  lifted out by a transcendence and waiting to be moved. */
export const STAGES = Object.freeze(["present", "seat", "loose"]);
