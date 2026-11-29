/**
 * PF2e HUD — class kits, marking a quarry: its stages and its timing.
 *
 * Marking is the gauge's own quarry slot (kits/view.mjs QUARRY), never an
 * object beside the rail. A press PRESENTS the target in the slot: its face
 * under an open reticle, the name this player may say, dim, inside a tone
 * hairline. Only PF2e's answer (the effect exists) commits it: the cut
 * wipes across the slot, the reticle closes on the face and the QUARRY tag
 * stamps. A press with no single target says so in the slot; a mark that
 * never lands lets the presented target go.
 *
 * The commit of a mark the player pressed for is a HERO BEAT first (RULES
 * 11): the slot's own parts scaled up above the gauge, breaking out of the
 * rail for one --gl-d-splash, then collapsing into the slot, which commits
 * as it lands. A red slash cuts across the rail, a slab on the 115° cut
 * wipes in with the target's face, a large reticle closes on it, QUARRY
 * stamps with the name under it and a shockwave ring goes out; then the
 * whole of it shrinks into the slot's reticle.
 *
 * The commit's steps are stated here once, because three files agree on
 * them: the stylesheet plays them from `--gph-kstamp` (a fraction of
 * `--gph-kmark`), which drive.mjs writes from this table; kits/moments.mjs
 * times the sound from it; kits/act.mjs the slot's return to the model.
 *
 * Pure.
 */

/** The press: the target is presented in the slot (and a refusal lets it go)
 *  over one small state change. */
export const PRESENT = Object.freeze({ length: "--gl-d-brisk", fallback: 260 });

/**
 * The commit, once PF2e has the mark (the `mark` beat):
 *
 *   stamp   the cut has wiped across the slot, the reticle has closed on the
 *           face and the tag stamps (the sound lands here)
 *   land    done: the slot is the model's again
 */
export const MARK = Object.freeze({ length: "--gl-d-move", fallback: 420, stamp: 0.45, land: 1 });

/**
 * The hero beat, before the slot's commit (fractions of one --gl-d-splash):
 *
 *   slash     the slash has crossed the rail and the slab is in
 *   stamp     the reticle has closed on the face; QUARRY stamps, the ring
 *             goes out (the stamp's sound lands here)
 *   collapse  the beat shrinks into the slot, whose own commit starts here
 */
export const HERO = Object.freeze({ length: "--gl-d-splash", fallback: 720, slash: 0.2, stamp: 0.42, collapse: 0.72 });

/** A press with no single target: the slot says "Target one creature" long
 *  enough to be read, then is the model's again. */
export const DENY = Object.freeze({ length: "--gl-d-cinematic", fallback: 1200 });

/** The stages the slot is drawn in while a mark stands (`data-stage`). */
export const MARK_STAGES = Object.freeze(["present", "pin", "deny", "refused"]);
