/**
 * PF2e HUD — class kits, Aim's instrument and its timing (draft, rework).
 *
 * SF2e's Aim (`aim`, an operative's action) designates one creature as the
 * operative's mark until their next turn, through its self effect "Effect:
 * Aim" (the `target:mark:aim` option the Sniper's own rules test). On the
 * rail it is the MARK CARD (kits/view.mjs MARKCARD): a slab hung on the
 * gauge's top edge, AIM, the mark's name and the mark's face in a reticle at
 * its right end, cut on the 115° cut. RULES §12: the instrument itself
 * transforms; no words are stamped.
 *
 * Press and answer, as the breech:
 *
 *   present  the press: the card rises out of the gauge into a scope view,
 *            the face large and out of focus, the reticle's corners wide and
 *            drifting with the breath. Nothing is marked yet.
 *   hold     PF2e's answer (Effect: Aim is on): in one length, the focus
 *            pulls (`focus`), the corners close and LOCK on the face with a
 *            glint (`lock`, kits/scope.mjs), and the card settles back down
 *            into the readout it lands as (`settle` .. `land`).
 *
 * A refusal shakes the card off. The breath is SPENT by the shot, the mark
 * is not: Aim lasts until the operative's next turn, so the round fired
 * while aimed sends a tracer down the card into the face (`loose`, the
 * gauge's beat), the corners spring off and the AIM slab drains; the name
 * stays until SF2e ends the effect. Whether a breath was let go is the
 * host's own, per effect, never stored (`host.aimLoose`).
 *
 * One table: the stylesheet's keyframes stop on these fractions (the kits
 * check holds them together), drive.mjs writes them, act.mjs fires the
 * glint on `lock`.
 *
 * Pure.
 */

export const HOLD = Object.freeze({ length: "--gl-d-reveal", fallback: 620, focus: 0.3, lock: 0.38, settle: 0.7, land: 1 });

/** The stages Aim's card is drawn in while a press is in flight. */
export const HOLD_STAGES = Object.freeze(["present", "hold"]);

/** The card's two sizes (CSS px): the readout at rest, the scope view while
 *  a press is in flight. The stylesheet states the same numbers
 *  (`--gph-mc-h`, `--gph-mc-hx`); the check holds them together. */
export const CARD = Object.freeze({ rest: 22, scope: 92 });
