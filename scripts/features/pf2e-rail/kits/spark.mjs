/**
 * PF2e HUD — class kits, the divine spark's move and its transcendence:
 * their timing (draft rework, 2026-11-30).
 *
 * The spark moves on the gauge itself, the instrument it already is: three
 * ikon presses and the spark, a diamond on the one that holds it (RULES 10).
 * A press on another ikon PRESENTS: four corner ticks close on it. PF2e's
 * answer commits, and the move is Reaper's centrepiece (RULES 12): the
 * instrument itself moves, and the light that does it belongs to the
 * fiction (a soul's light leaving one vessel for another, kits/burst.mjs):
 *
 *   the old ikon draws the spark in (its press tightens, motes are pulled
 *   into it), the spark tears out and arcs over the gauge on a trail of
 *   wisps, dives into the new ikon, and the immanence fills it from below
 *   on the 115° cut while a ring opens off it and the gauge's tone line runs
 *   out from it both ways. The immanence card (kits/card.mjs) slides up out
 *   of the gauge with what the ikon now grants, in the rail's own type.
 *
 * A transcendence spends the immanence: the spark draws in tight, a column
 * of the soul's light goes up out of its ikon and a hairline shock runs
 * along the rail, the ikon is left hollow, and the spark comes back down out
 * of the light to hang loose over it, free to be moved.
 *
 * Stated here once, because four files have to agree on it: when each step
 * lands, as fractions of one length (a motion token, so the tier scales it).
 * The stylesheet plays the steps from `--gph-kseat` / `--gph-ktrans`;
 * kits/burst.mjs is handed the same fractions; kits/moments.mjs times the
 * sounds from it; kits/act.mjs starts the card from it.
 *
 * Pure.
 */

/**
 * The move, once PF2e has moved the spark:
 *
 *   gather  the old ikon has drawn the spark in (its press tightened)
 *   leave   the spark tears out of it; the old ikon's art drains
 *   arrive  the spark dives into the new ikon (it dips, then springs)
 *   fill    the immanence has filled the new ikon; the tone line has run
 *           the gauge; the ring is out
 *   land    the gauge rests: the name slot reads the new transcendence
 *
 * Before any of it the target is only PRESENTED (the `present` stage). A
 * move PF2e refuses, or one Shift Immanence has no use left for, springs
 * the ticks back open and the gauge says "Spent this round".
 */
export const SEAT = Object.freeze({ length: "--gl-d-cinematic", fallback: 1200, gather: 0.14, leave: 0.18, arrive: 0.5, fill: 0.7, land: 0.86 });

/**
 * A transcendence, once PF2e has used it:
 *
 *   gather  the spark has drawn in tight (the ikon press tightens)
 *   erupt   the column goes up out of the ikon, the shock runs the rail
 *   crest   the column at its height; the ikon is hollow
 *   loose   the spark has come back down to hang over its ikon
 *   land    the light is gone; the gauge waits: "Move the spark"
 */
export const TRANSCEND = Object.freeze({ length: "--gl-d-cinematic", fallback: 1200, gather: 0.1, erupt: 0.16, crest: 0.42, loose: 0.62, land: 0.9 });

/** The stages the gauge's ikons are drawn in (`data-stage`): `present` the
 *  ticks closed on a target, `seat` the move playing, `transcend` the
 *  transcendence playing, `loose` the spark lifted out by a transcendence
 *  and waiting to be moved. */
export const STAGES = Object.freeze(["present", "seat", "transcend", "loose"]);
