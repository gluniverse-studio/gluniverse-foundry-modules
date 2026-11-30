/**
 * PF2e HUD — class kits, marking a quarry: its stages and its timing.
 *
 * Marking is the gauge's own quarry slot (kits/view.mjs QUARRY), never an
 * object beside the rail. The slot is an EYE WINDOW: the quarry's eyes in a
 * narrow band, held by four corner brackets in the tone (the reticle, drawn
 * as HUD parts). A press PRESENTS the target there: its eyes dim and grey,
 * the brackets open wide, the name dim. Only PF2e's answer (the effect
 * exists) commits it. A press with no single target says so in the slot; a
 * mark that never lands lets the presented target go.
 *
 * The commit of a mark the player pressed for is a HERO BEAT first (RULES
 * 11 and 12): the instrument itself transforms. The slot's window unfolds
 * into a quarry card the width of the gauge, standing on it (kits/view.mjs
 * QHERO); a band of the tone's light runs along the 115° cut and lights
 * the eyes; the brackets close in from the card's corners and lock on
 * them; a glint crosses the eye line; the name sits under it in the rail's
 * own type with the small QUARRY tag. Then the card folds back into the
 * window it came out of, and a spectral wisp of the tone (kits/scent.mjs,
 * WebGL; a CSS afterimage without it) trails the fold and thins away. The
 * slot's own commit plays as the fold lands: the brackets snap shut and
 * the tag stamps. No poster type, no slash.
 *
 * The steps are stated here once, because four files agree on them: the
 * stylesheet plays them (drive.mjs writes the fractions), kits/moments.mjs
 * times the sound, kits/act.mjs the slot's return and the wisp.
 *
 * Pure.
 */

/** The press: the target is presented in the slot (and a refusal lets it go)
 *  over one small state change. */
export const PRESENT = Object.freeze({ length: "--gl-d-brisk", fallback: 260 });

/**
 * The slot's commit, once PF2e has the mark (the `mark` beat):
 *
 *   stamp   the brackets have snapped shut on the eyes and the tag stamps
 *           (the sound lands here)
 *   land    done: the slot is the model's again
 */
export const MARK = Object.freeze({ length: "--gl-d-move", fallback: 420, stamp: 0.45, land: 1 });

/**
 * The hero beat, before the slot's commit (fractions of one --gl-d-splash):
 *
 *   open   the window has unfolded into the card, the eyes still unlit;
 *          the light starts along the cut
 *   lock   the light has crossed the eyes, the brackets lock on them, the
 *          glint crosses the eye line and the name is set (the sound lands)
 *   fold   the hold ends: the card folds back into the slot's window, the
 *          wisp trailing it; the slot's own commit starts here
 */
export const HERO = Object.freeze({ length: "--gl-d-splash", fallback: 720, open: 0.2, lock: 0.46, fold: 0.7 });

/** The wisp the fold leaves (kits/scent.mjs): its length, from the fold. */
export const SCENT = Object.freeze({ length: "--gl-d-glide", fallback: 540 });

/** A press with no single target: the slot says "Target one creature" long
 *  enough to be read, then is the model's again. */
export const DENY = Object.freeze({ length: "--gl-d-cinematic", fallback: 1200 });

/** The stages the slot is drawn in while a mark stands (`data-stage`). */
export const MARK_STAGES = Object.freeze(["present", "pin", "deny", "refused"]);
