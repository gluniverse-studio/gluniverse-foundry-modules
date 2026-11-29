/**
 * PF2e HUD — class kits, Aim's instrument and its timing (draft).
 *
 * SF2e's Aim (`aim`, an operative's action) designates one creature as the
 * operative's mark until their next turn, through its self effect "Effect:
 * Aim" (the `target:mark:aim` option the Sniper's own rules test). On the
 * rail it is an instrument, not an object (RULES §10): the gauge's lens holds
 * the mark's face in four tone ticks, and a tag hangs on the gauge's top edge,
 * AIM and the mark's name, a tone slab while the aim is held.
 *
 * Press and answer, as the breech: the press PRESENTS (the tag stands in
 * hairline, a tone line travelling under it, the `present` stage); PF2e's
 * answer to that press commits (the `hold` stage: the slab wipes in along
 * the cut and snaps, heard), and a refusal shakes the tag off.
 *
 * The breath is SPENT by the shot, the mark is not. Aim's benefit lasts until
 * the operative's next turn (every ranged Strike against the mark), so the
 * round being fired drains the slab back to hairline (`loose`) and the lens's
 * ticks spring off; the name stays until SF2e ends the effect. Whether a
 * breath was let go is the host's own, per effect, never stored
 * (`host.aimLoose`).
 *
 *   snap   the slab has filled: it stamps, the click is heard
 *   land   done: the rail is drawn again, the lens takes the face
 *
 * Pure.
 */

export const HOLD = Object.freeze({ length: "--gl-d-move", fallback: 420, snap: 0.6, land: 1 });

/** The stages Aim's tag is drawn in while a press is in flight. */
export const HOLD_STAGES = Object.freeze(["present", "hold"]);
