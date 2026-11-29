/**
 * PF2e HUD — class kits, the lid: marking a quarry, and its timing.
 *
 * The quarry kit's object is a specimen case's lid, risen out of the gauge
 * (kits/view.mjs LID): a card frame, a pin on a sprung arm, a spool of thread
 * in the kit's tone. No blade, no body, no kill: the card is the target's own
 * token image, so it cannot disagree with the map. The steps of one mark are
 * stated here once, because three files have to agree on them:
 *
 *   the stylesheet plays them from `--gph-lpin` / `--gph-lthread` (fractions
 *   of `--gph-lseat`), which drive.mjs writes from this table; kits/moments.mjs
 *   times the sounds from it; kits/act.mjs the lid's return to the gauge.
 *
 * Pure.
 */

/**
 * Before PF2e answers, a press only PRESENTS: the lid rises with its frame
 * empty (`RISE`), then the target's card slides into the frame, askew and
 * unpinned (`PRESENT`). Nothing is pinned until the character has the mark.
 */
export const RISE = Object.freeze({ length: "--gl-d-swift", fallback: 340 });
export const PRESENT = Object.freeze({ length: "--gl-d-brisk", fallback: 260 });

/**
 * The pin, once PF2e has the mark (the `mark` beat played on the open lid).
 * `length` is the token one length is read from; the rest are fractions:
 *
 *   pin     the arm has driven the pin through the card; the card squares up
 *   thread  the thread has run from the spool and snaps taut; a glint on the pin
 *   sink    the lid starts back down into the gauge
 *   land    the gauge has it: the reticle takes the face and the name
 */
export const HUNT = Object.freeze({ length: "--gl-d-slow", fallback: 920, pin: 0.4, thread: 0.55, sink: 0.7, land: 0.9 });

/** A press with no single target: the empty frame rises, shakes once (one
 *  --gl-d-move, once risen), says "Target one creature" long enough to be
 *  read, and sinks from `sink` of the length. */
export const DENY = Object.freeze({ length: "--gl-d-cinematic", fallback: 1200, sink: 0.8 });

/** The stages a lid is drawn in (`data-stage`); none is the empty lid. */
export const LID_STAGES = Object.freeze(["present", "pin", "deny", "refused"]);
