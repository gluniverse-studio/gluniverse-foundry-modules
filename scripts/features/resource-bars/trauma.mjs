/**
 * GLUniverse Suite — resource bars: reading Trueworld's Trauma.
 *
 * Trueworld takes the top of a player character's Hit Points away: each Trauma
 * seals a tenth of them and Drained seals more, until the character rests. The
 * bar is where the table is already looking, so it is where that has to show:
 * the sealed span, the seam at the recoverable ceiling, and the fracture a
 * Severe Blow leaves.
 *
 * ── The contract ──
 *
 * Reading across a feature line is a real dependency (see break.mjs), and this
 * one is held the same way:
 *
 *   - Nothing here restates a rule. Every number is `trueworld/vitality.mjs`'s
 *     (`pcVitality`, which is `derivePcPrep`: `computeRecoverableCeiling` over
 *     `readTrauma` and `drainedOf`). This file only turns them into shares of
 *     the bar.
 *   - Nothing is ever written. Trueworld owns Trauma and the GM-only paths that
 *     set it.
 *   - It self-gates on Trueworld being enabled, and Trueworld's module is loaded
 *     with a dynamic `import()` only then: a world running the bars alone never
 *     loads it, and cannot draw a seal from a flag a switched-off feature left.
 *
 * ── Permission ──
 *
 * The seal changes what the bar's length means and prints a maximum, so it is
 * a number: the host draws it only for a viewer `canViewNumbers` allows. This
 * file decides nothing about who sees what.
 */

import { Suite } from "../../core/registry.mjs";

/** The feature whose state this is. Nothing here runs while it is off. */
export const TRAUMA_SOURCE_FEATURE = "trueworld";

/** Where the bar binds a character's Hit Points; a bar bound elsewhere has no ceiling. */
export const HP_ATTRIBUTE = "attributes.hp";

let source = null;
let loading = null;

/** True when the feature that owns Trauma is actually running. */
export function traumaSourceActive() {
  try {
    return Suite.enabled(TRAUMA_SOURCE_FEATURE);
  } catch {
    return false;                     // settings not ready yet; nothing is sealed
  }
}

/**
 * Load Trueworld's readers. Resolves true once they can be read, false while
 * Trueworld is off (nothing is imported then) or if the module will not load.
 */
export function loadTraumaSource() {
  if (!traumaSourceActive()) return Promise.resolve(false);
  if (source) return Promise.resolve(true);
  loading ??= import("../trueworld/vitality.mjs")
    .then((mod) => { source = mod; return true; })
    .catch(() => { loading = null; return false; });
  return loading;
}

/** Hand the readers in directly: the check tool and the preview, which have no registry to ask. */
export function setTraumaSource(mod) {
  source = mod ?? null;
}

const clamp01 = (n) => (n < 0 ? 0 : n > 1 ? 1 : n);

/**
 * Trueworld's Trauma for the character on this token, or null: no Trueworld, or
 * not a player character (an NPC carries none).
 *
 * `seal` is what is sealed on the primary bar, or null while Bounded Vitality
 * is off or the bar is bound to something that is not Hit Points: `ceil` is the
 * recoverable ceiling as a share of the character's whole maximum (`base`), so
 * the bar is drawn on `base` and the span past `ceil` is sealed. `tone` and
 * `penalty` are Trueworld's own answers; `event` is its newest Trauma event,
 * which the host fires a Severe Blow from.
 *
 * @returns {{ seal: { ceil: number, base: number, ceiling: number } | null, tone: string,
 *   penalty: boolean, event: { id: string, reason: string, at: number } | null } | null}
 */
export function readTrauma(token) {
  if (!source || !traumaSourceActive()) return null;
  let v;
  try {
    v = source.pcVitality(token?.actor);
  } catch {
    return null;                      // a character Trueworld cannot prepare shows nothing
  }
  if (!v) return null;
  const bound = token?.document?.bar1?.attribute;
  const base = Number(v.base), ceiling = Number(v.ceiling);
  const sealed = (bound == null || bound === HP_ATTRIBUTE) && base > 0 && Number.isFinite(ceiling);
  return {
    seal: sealed ? { ceil: clamp01(ceiling / base), base, ceiling } : null,
    tone: v.tone,
    penalty: !!v.penalty,
    event: v.event ?? null,
  };
}

/** Is this event a Severe Blow (Trueworld's own reason for it)? */
export function isSevereBlow(event) {
  return !!event && !!source && event.reason === source.TRAUMA_REASONS.severeBlow;
}
