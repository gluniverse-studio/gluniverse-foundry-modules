/**
 * GLUniverse Suite — resource bars: reading the Trauma feature.
 *
 * Trauma takes the top of a player character's Hit Points away: each Trauma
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
 *   - Nothing here restates a rule. Every number is `trauma/vitality.mjs`'s
 *     (`pcVitality`, which is the feature's `vitalityOf` over the character's
 *     Trauma flag, Drained and PF2e's own maximum). This file only turns them
 *     into shares of the bar.
 *   - Nothing is ever written. The Trauma feature owns Trauma and the GM-only
 *     paths that set it.
 *   - It self-gates on the Trauma feature being enabled, and its module is
 *     loaded with a dynamic `import()` only then: a world running the bars
 *     alone never loads it, and cannot draw a seal from a flag a switched-off
 *     feature left. It also asks the module whether it is `live()`: the toggle
 *     reads as on from the GM's tick, the ceiling holds Hit Points only after
 *     the reload.
 *
 * ── Permission ──
 *
 * The seal changes what the bar's length means and prints a maximum, so it is
 * a number: the host draws it only for a viewer `canViewNumbers` allows. This
 * file decides nothing about who sees what.
 */

import { Suite } from "../../core/registry.mjs";

/** The feature whose state this is. Nothing here runs while it is off. */
export const TRAUMA_SOURCE_FEATURE = "trauma";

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
 * Load the Trauma readers. Resolves true once they can be read, false while
 * the feature is off (nothing is imported then) or if the module will not load.
 */
export function loadTraumaSource() {
  if (!traumaSourceActive()) return Promise.resolve(false);
  if (source) return Promise.resolve(true);
  loading ??= import("../trauma/vitality.mjs")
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
 * The Trauma of the character on this token, or null: the feature is off, or
 * not a player character (an NPC carries none).
 *
 * `seal` is what is sealed on the primary bar, or null when the reading has no
 * maximum or the bar is bound to something that is not Hit Points: `ceil` is the
 * recoverable ceiling as a share of the character's whole maximum (`base`), so
 * the bar is drawn on `base` and the span past `ceil` is sealed. `tone` and
 * `penalty` are the feature's own answers; `event` is its newest Trauma event,
 * which the host fires a Severe Blow from.
 *
 * @returns {{ seal: { ceil: number, base: number, ceiling: number } | null, tone: string,
 *   penalty: boolean, event: { id: string, reason: string, at: number, after: string[] } | null } | null}
 */
export function readTrauma(token) {
  if (!source || !traumaSourceActive() || !source.live()) return null;
  let v;
  try {
    v = source.pcVitality(token?.actor);
  } catch {
    return null;                      // a character the reader cannot read shows nothing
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

/**
 * Did this event happen since the last reading? `seen` is what that reading
 * held: undefined when there was none (the first reading of a token, or the
 * first after the feature's answer went away), null when the log held no Trauma
 * event, otherwise the newest event's id.
 *
 * A first reading only records, so a scene loading replays nothing. After
 * that an event is new when it follows the one seen in the character's own
 * event log (`event.after`). A log rewritten back to an older event does not
 * follow the one it replaced, and fires nothing. No clock is compared: an
 * event's time is the writing client's.
 */
export function traumaEventIsNew(seen, event) {
  if (seen === undefined || !event || event.id === seen) return false;
  return seen === null || (event.after ?? []).includes(seen);
}

/**
 * How the primary bar is scaled for one viewer. `span` is the model's ceiling
 * as a share of the whole maximum (1 with nothing sealed), `sealed` whether
 * Trauma seals anything on this bar, `mayRead` whether this viewer may read
 * the bar's numbers.
 *
 * A viewer who may read them gets the seal: `ceil` is the span and lengths are
 * drawn as they are (`on` is the identity). A viewer who may not gets the bar
 * as it was, Hit Points over what can be recovered: no seal (`ceil` 1) and
 * every length stretched back onto the ceiling's scale, never past the end.
 */
export function sealScale(span, { sealed = false, mayRead = false } = {}) {
  if (!sealed) return { ceil: 1, on: (v) => v };
  if (mayRead) return { ceil: span, on: (v) => v };
  const k = 1 / Math.max(span, 1e-4);
  return { ceil: 1, on: (v) => Math.min(1, v * k) };
}

/** Is this event a Severe Blow (the feature's own reason for it)? */
export function isSevereBlow(event) {
  return !!event && !!source && event.reason === source.TRAUMA_REASONS.severeBlow;
}
