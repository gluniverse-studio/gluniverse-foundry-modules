/**
 * PF2e HUD — class kits, the monk's instrument: its stages and its timing
 * (DRAFT; kits/view.mjs MONK and STANCES).
 *
 * The monk's kit is a HUD instrument built from the rail's own parts, never
 * a prop (no board, no mallets, no fist): on the gauge, the stance's slab,
 * the qi pips, the Stunning Blows chip and the Flurry press with its two
 * Strike slots; in the drawer the sigil opens, a slab per stance, the qi
 * readout with its numeral, the Flurry row and the Stunning Blows chip.
 * Everything reads the monk's own state: nothing of a creature he strikes
 * is read or drawn.
 *
 * Press and answer, as the breech: a press reacts at once (a stance's slab
 * is PRESENTED, Flurry's slots ARM), and the commit plays only on PF2e's
 * answer (the stance's slab re-forms once PF2e has applied it; a slot fills
 * once its own Strike's message is posted and its dice have landed; the
 * Stunning Blows chip answers once the save PF2e rolls from the damage
 * card's note has landed). A refusal, or a Strike let go, backs out quietly.
 *
 * Pure.
 */

/**
 * Every step as a motion token (the motion tier scales all of it):
 *
 *   present  a stance's slab lifts and its hairline draws (the press)
 *   arm      Flurry's two slots arm (the press)
 *   fill     a slot fills (its Strike's dice have landed)
 *   land     Stunning Blows landed: its chip stamps, a cut wipes the press
 *   pip      a qi pip seats or empties, its numeral rolls
 *   clear    the slots let go once the Flurry is over
 *   linger   how long the filled slots stay before they clear
 *
 * `stamp` is a stance going in once PF2e has applied it, as fractions of one
 * length: the tone wipes the slab on the cut up to `stamp`, where the tag
 * stamps HELD (the sound), and the row has settled by `settle`.
 */
export const MONK = Object.freeze({
  present: "--gl-d-tap", arm: "--gl-d-quick", fill: "--gl-d-tap", land: "--gl-d-move", pip: "--gl-d-brisk",
  clear: "--gl-d-quick", linger: "--gl-d-cinematic",
  stamp: Object.freeze({ length: "--gl-d-move", fallback: 320, stamp: 0.45, settle: 1 }),
});

/** Where a stance's slab stands in the drawer (`data-stage` on the list):
 *  presented, or going in. None is at rest. */
export const STANCE_STAGES = Object.freeze(["present", "stamp"]);
/** Where Flurry's two slots stand (`data-flurry`): both armed, the first
 *  filled, both filled. None is both empty. */
export const FLURRY_STEPS = Object.freeze(["arm", "one", "two"]);

/** How long, in ms, Stunning Blows waits for its save after a Flurry that
 *  threatened it outside an encounter (kits/act.mjs stunThreat): long
 *  enough to roll damage and for the GM to roll the save from the card's
 *  note, short enough that a save rolled for something else much later is
 *  not taken for it. In an encounter the wait ends with the turn instead
 *  (kits/act.mjs stunTurnEnded). Nothing of the creature is kept past it. */
export const STUN_WATCH = 3 * 60 * 1000;
/** Where the Stunning Blows chip stands (`data-stun`): waiting on the save.
 *  None is at rest (armed or not). */
export const STUN_STATES = Object.freeze(["wait"]);
