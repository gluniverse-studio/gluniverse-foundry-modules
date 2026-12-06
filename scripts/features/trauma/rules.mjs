/**
 * Trauma — the rules. Pure: state in, state out, no Foundry globals.
 *
 * Every number the feature writes or shows is decided here, and
 * tools/trauma-check.mjs drives these functions directly. The glue (prepare,
 * damage, store) reads the world into plain values and calls them.
 *
 *   - A player character gains at most one Trauma per damage event: when it
 *     drops from above 0 to 0 Hit Points, or takes a Severe Blow (Hit Points
 *     actually lost, after resistances, a shield and temporary Hit Points, of
 *     at least half its base maximum, from a critical hit or a critically
 *     failed save). Dropping to 0 wins when both hold.
 *   - The track is five long. At Trauma 5 a further Trauma adds a
 *     Trauma-Doomed instead.
 *   - Each Trauma holds back a tenth of the maximum:
 *     ceiling = max(1, floor(drainedMax × (10 − T) / 10)), where drainedMax is
 *     PF2e's own maximum (Drained already off) and the base maximum is that
 *     plus Drained × level, what it would be without Drained.
 *   - From Trauma 3: −1 to AC and saves, −5 ft to every Speed.
 *   - Trauma-Doomed counts with Doomed toward death:
 *     effective doomed = min(3, doomed + Trauma-Doomed). Ordinary rest does
 *     not clear it.
 *   - Safe Haven clears all Trauma and Trauma-Doomed. Camp keeps them, except
 *     Camp Surgery on one patient: a Success takes one Trauma, a Critical
 *     Success two; Trauma-Doomed stays.
 */

import { DOOMED_CAP, EVENT_LOG_LIMIT, FLAGS, TRAUMA_MAX, TRAUMA_REASONS, readFlag } from "./constants.mjs";

const int = (v, d = 0) => {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? n : d;
};
const nonNeg = (v) => Math.max(0, int(v, 0));

/** A character's stored Trauma, from its raw flags. Unknown fields on the flag are kept in `raw`. */
export function readState(flags) {
  const raw = readFlag(flags, FLAGS.trauma);
  const obj = raw && typeof raw === "object" ? raw : {};
  return {
    trauma: Math.min(TRAUMA_MAX, nonNeg(obj.trauma)),
    traumaDoomed: nonNeg(obj.traumaDoomed),
    raw: obj,
  };
}

/** The flag value to write for a state, keeping whatever else the flag held. */
export const stateValue = (raw, { trauma, traumaDoomed }) => ({ ...(raw ?? {}), trauma, traumaDoomed });

/** What the maximum would be without Drained. PF2e takes max(1, level) per point. */
export function baseMaxOf({ drainedMax, drained = 0, level = 1 }) {
  return Math.max(1, nonNeg(drainedMax) + nonNeg(drained) * Math.max(1, int(level, 1)));
}

/** The recoverable ceiling: each Trauma holds back a tenth of the drained maximum. */
export function ceilingOf(drainedMax, trauma) {
  const t = Math.min(TRAUMA_MAX, nonNeg(trauma));
  return Math.max(1, Math.floor((Math.max(1, nonNeg(drainedMax)) * (10 - t)) / 10));
}

/** The Trauma 3+ penalties, as modifiers (0 below the zone). */
export function penaltiesOf(trauma) {
  const on = nonNeg(trauma) >= 3;
  return { acSave: on ? -1 : 0, speed: on ? -5 : 0, on };
}

export const effectiveDoomed = (doomed = 0, traumaDoomed = 0) => Math.min(DOOMED_CAP, nonNeg(doomed) + nonNeg(traumaDoomed));

/**
 * How much further than PF2e's own doomed the dying maximum must come down.
 * PF2e already takes doomed off `dying.max`; Trauma-Doomed adds only what lifts
 * the effective value, never past the cap.
 */
export function dyingShift(doomed = 0, traumaDoomed = 0) {
  return Math.max(0, effectiveDoomed(doomed, traumaDoomed) - nonNeg(doomed));
}

/** One more Trauma: the next pip, or a Trauma-Doomed once the track is full. */
export function gain({ trauma = 0, traumaDoomed = 0 } = {}) {
  const t = Math.min(TRAUMA_MAX, nonNeg(trauma)), d = nonNeg(traumaDoomed);
  return t >= TRAUMA_MAX ? { trauma: t, traumaDoomed: d + 1, overflow: true } : { trauma: t + 1, traumaDoomed: d, overflow: false };
}

/**
 * The GM's hand: +n gains n times; −n is gain's exact inverse, a
 * Trauma-Doomed first (it is what the last gains added), then the pips.
 */
export function adjust(state, delta) {
  let s = { trauma: Math.min(TRAUMA_MAX, nonNeg(state?.trauma)), traumaDoomed: nonNeg(state?.traumaDoomed) };
  const n = int(delta, 0);
  for (let i = 0; i < n; i++) s = gain(s);
  for (let i = 0; i < -n; i++) {
    if (s.traumaDoomed > 0) s = { ...s, traumaDoomed: s.traumaDoomed - 1 };
    else if (s.trauma > 0) s = { ...s, trauma: s.trauma - 1 };
  }
  return { trauma: s.trauma, traumaDoomed: s.traumaDoomed };
}

/**
 * Did this damage event give a Trauma, and why? `critical` is a critical hit
 * or a critically failed save, already verified. Null when it gave none.
 */
export function traumaTrigger({ oldHp, newHp, base, critical = false }) {
  const was = nonNeg(oldHp), now = nonNeg(newHp);
  if (was > 0 && now === 0) return TRAUMA_REASONS.droppedToZero;
  if (critical && was - now >= 0.5 * Math.max(1, nonNeg(base))) return TRAUMA_REASONS.severeBlow;
  return null;
}

/** The state after a rest. `surgery` applies only at Camp, and only to the patient it is passed for. */
export function restOutcome({ site = "camp", trauma = 0, traumaDoomed = 0, surgery = "none" } = {}) {
  const t = Math.min(TRAUMA_MAX, nonNeg(trauma)), d = nonNeg(traumaDoomed);
  if (site === "haven") return { trauma: 0, traumaDoomed: 0 };
  const off = surgery === "criticalSuccess" ? 2 : surgery === "success" ? 1 : 0;
  return { trauma: Math.max(0, t - off), traumaDoomed: d };
}

/** The tone for a count: steel with none, amber 1–2, ember in the penalty zone, red at a full track. */
export function traumaTone(trauma) {
  const n = nonNeg(trauma);
  if (n >= TRAUMA_MAX) return "red";
  if (n >= 3) return "ember";
  if (n >= 1) return "amber";
  return "steel";
}

/**
 * The track, one entry per pip: its count, the tone at that count, and
 * whether it stands in the penalty zone (where the tone first changes).
 */
export const TRAUMA_TRACK = Object.freeze(
  Array.from({ length: TRAUMA_MAX }, (_, i) => i + 1).map((n) => Object.freeze({ n, tone: traumaTone(n), zone: penaltiesOf(n).on })),
);

/** Append an entry, keeping the newest EVENT_LOG_LIMIT. */
export function appendEventLog(log, entry) {
  const next = Array.isArray(log) ? [...log, entry] : [entry];
  return next.length > EVENT_LOG_LIMIT ? next.slice(next.length - EVENT_LOG_LIMIT) : next;
}

/**
 * The newest logged event that gave a Trauma, or null:
 * `{ id, reason, at, after }`, `after` being the ids logged before it, oldest
 * first. A reader fires a beat once, on an id that follows the last it saw.
 * The order is the log's own, never `at` (the writing client's clock).
 */
export function lastTraumaEventOf(log) {
  if (!Array.isArray(log)) return null;
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i];
    if (!e?.eventId || !e.reason) continue;
    const after = [];
    for (let j = 0; j < i; j++) if (log[j]?.eventId) after.push(String(log[j].eventId));
    return { id: String(e.eventId), reason: String(e.reason), at: Number(e.timestamp) || 0, after };
  }
  return null;
}

/**
 * Everything a reader shows for one character, from plain inputs. `drainedMax`
 * is PF2e's prepared maximum before the ceiling is put on it.
 */
export function vitalityOf({ trauma = 0, traumaDoomed = 0, drained = 0, level = 1, drainedMax = 1 }) {
  const t = Math.min(TRAUMA_MAX, nonNeg(trauma));
  const dm = Math.max(1, nonNeg(drainedMax));
  return {
    trauma: t,
    traumaDoomed: nonNeg(traumaDoomed),
    drained: nonNeg(drained),
    tone: traumaTone(t),
    penalty: penaltiesOf(t).on,
    base: baseMaxOf({ drainedMax: dm, drained, level }),
    drainedMax: dm,
    ceiling: ceilingOf(dm, t),
  };
}
