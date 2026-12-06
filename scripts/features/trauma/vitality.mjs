/**
 * Trauma — a player character's Trauma, for every surface that shows it.
 *
 * Resource Bars and the PF2e HUD load this module lazily, and only while the
 * `trauma` feature is enabled, and print what it returns: neither restates a
 * rule. The sheet strip, the rest window and the GM's writes read it too.
 *
 * It also holds the one piece of data preparation the feature does
 * (`sealPrepared`), because the reading and the preparation must agree: PF2e
 * builds a character's maximum (Drained already off), and this module records
 * that maximum, then puts the ceiling on the prepared `hp.max` and clamps
 * `hp.value` to it. Under a seal the prepared maximum IS the ceiling, so a
 * reader that wants the whole maximum (`base`) asks here. Nothing is written to
 * a document; the cache is keyed by the prepared actor instance.
 *
 * No Foundry globals at import: the check tools and the previews load it
 * under plain Node.
 */

import { FLAGS, TRAUMA_REASONS, readFlag } from "./constants.mjs";
import { TRAUMA_TRACK, dyingShift, effectiveDoomed, lastTraumaEventOf, readState, vitalityOf } from "./rules.mjs";

export { TRAUMA_TRACK, TRAUMA_REASONS };

/** The last preparation's reading, per prepared actor instance. */
export const PREP = new WeakMap();

let running = false;

/** Called from the feature's onInit, once its preparation is installed. */
export function markLive(on = true) {
  running = !!on;
}

/**
 * Is Trauma actually running on this client? The feature's toggle reads as on
 * from the moment the GM ticks it, but the ceiling is put on Hit Points by a
 * preparation installed at init, after the reload. Until then a reader that
 * printed the numbers would show a ceiling nothing is holding.
 */
export function live() {
  return running;
}

const int = (v, d = 0) => {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? n : d;
};

/** A valued condition's value on a PF2e actor, 0 without it. */
export function conditionValue(actor, slug) {
  const c = actor?.getCondition?.(slug);
  return Math.max(0, int(c?.value ?? c?.system?.value?.value, 0));
}

/** The level PF2e's Drained multiplies by. */
export const levelOf = (actor) => Math.max(0, int(actor?.level ?? actor?.system?.details?.level?.value, 1));

/**
 * Put the ceiling on a character's prepared Hit Points and Trauma-Doomed on
 * its dying maximum. Runs after PF2e's own `prepareDerivedData`. Returns the
 * reading, or null for anything that is not a character with Hit Points.
 */
export function sealPrepared(actor) {
  if (actor?.type !== "character") return null;
  const attrs = actor.system?.attributes;
  const hp = attrs?.hp;
  if (!hp) return null;
  const st = readState(actor.flags);
  const v = vitalityOf({ ...st, drained: conditionValue(actor, "drained"), level: levelOf(actor), drainedMax: hp.max });
  PREP.set(actor, v);
  hp.max = v.ceiling;
  const src = int(actor._source?.system?.attributes?.hp?.value, int(hp.value, v.ceiling));
  hp.value = Math.max(0, Math.min(src, v.ceiling));

  /* PF2e takes doomed off the dying maximum already; Trauma-Doomed comes off
     as far as it lifts the effective value. The doomed shown is the effective
     one, so a gauge of `max + doomed` keeps its length. */
  const doomed = attrs.doomed && typeof attrs.doomed === "object" ? Math.max(0, int(attrs.doomed.value, 0)) : conditionValue(actor, "doomed");
  const shift = dyingShift(doomed, st.traumaDoomed);
  if (shift > 0 && attrs.dying && typeof attrs.dying === "object") {
    attrs.dying.max = Math.max(0, int(attrs.dying.max, 4) - shift);
    attrs.dying.value = Math.min(Math.max(0, int(attrs.dying.value, 0)), attrs.dying.max);
    if (attrs.doomed && typeof attrs.doomed === "object") attrs.doomed.value = effectiveDoomed(doomed, st.traumaDoomed);
  }
  return v;
}

/** The newest logged event that gave this character a Trauma, or null. */
export function lastTraumaEvent(actor) {
  return lastTraumaEventOf(readFlag(actor?.flags, FLAGS.eventLog));
}

/**
 * A player character's Trauma, or null for anything else (an NPC, a hazard
 * and a familiar carry none).
 *
 * `tone` is the word for the count (steel, amber, ember, red) and `penalty`
 * whether the Trauma 3+ penalties apply. `base`, `drainedMax` and `ceiling`
 * are the three marks of the ceiling meter: the maximum before anything, after
 * Drained, and after Trauma too.
 *
 * @returns {{ trauma: number, traumaDoomed: number, drained: number, tone: string, penalty: boolean,
 *   base: number, drainedMax: number, ceiling: number,
 *   event: {id: string, reason: string, at: number, after: string[]}|null } | null}
 */
export function pcVitality(actor) {
  if (actor?.type !== "character") return null;
  /* Without a preparation on record the prepared maximum is still PF2e's own. */
  const v = PREP.get(actor)
    ?? vitalityOf({ ...readState(actor.flags), drained: conditionValue(actor, "drained"), level: levelOf(actor), drainedMax: actor.system?.attributes?.hp?.max });
  return { ...v, event: lastTraumaEvent(actor) };
}
