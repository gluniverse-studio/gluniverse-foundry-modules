/**
 * Trueworld PF2e v2.0 — a PC's Trauma, for the features that show it.
 *
 * Resource Bars and the PF2e HUD draw Trauma, the recoverable ceiling and a
 * Severe Blow. Neither restates a formula: both load this module (lazily, and
 * only while `trueworld` is enabled) and print what it returns. Everything here
 * is a reading. Nothing is written, and no visibility is decided: the bar keeps
 * its own gate and the HUD shows a character's own rail.
 *
 * The numbers are `derivePcPrep`'s, which is `computeRecoverableCeiling` and
 * `pcBaseMaxHp` over `readTrauma` and `drainedOf`. `PREP` holds the answer the
 * last data preparation made for this actor, so a token refresh costs a map
 * lookup and never a walk of the character's feats.
 */

import { FLAGS, readFlag } from "./constants.mjs";
import { PREP, derivePcPrep, prepareActive } from "./actors.mjs";
import { TREAT_WOUNDS_TABLE } from "./rules.mjs";
import { treatWoundsFormula } from "./pc-rules.mjs";
import { readDials } from "./settings.mjs";
import { healerTreat, twTreatRows } from "./medicine-rules.mjs";
import { pf2eTreatRows } from "../../core/pf2e-medicine.mjs";
import { traumaTone } from "./view.mjs";

/**
 * Is Trueworld actually running on this client? Its toggle reads as on from
 * the moment the GM ticks it, but its preparation (the ceiling on Hit Points)
 * and its Treat Wounds are installed at init, after the reload. Until then its
 * numbers are not in force, and a reader that printed them would show a
 * ceiling nothing is holding. Every reader asks this beside the toggle.
 */
export function live() {
  return prepareActive();
}

/** The reasons an event in the log gave a Trauma (`commitTrauma`'s, in damage.mjs). */
export const TRAUMA_REASONS = Object.freeze({ severeBlow: "severeBlow", droppedToZero: "droppedToZero" });

/**
 * The Trauma track, one entry per pip: its count, the panel's tone at that
 * count, and whether it stands in the penalty zone (`traumaTone` changes tone
 * exactly where the Trauma 3+ penalties begin). Five pips, as the panel draws
 * them and as `resolveDamageTrauma` caps the count; trueworld-check holds the
 * length and every zone to that rule.
 */
export const TRAUMA_TRACK = Object.freeze([1, 2, 3, 4, 5].map((n) => Object.freeze({ n, tone: traumaTone(n), zone: traumaTone(n) !== traumaTone(1) })));

/** PF2e's proficiency ranks, by `rank` number, as TREAT_WOUNDS_TABLE names them. */
const RANK_KEYS = Object.freeze(["untrained", "trained", "expert", "master", "legendary"]);

/**
 * The newest logged event that gave this character a Trauma, or null.
 * `{ id, reason, at, after }`: `after` is the ids of every event logged before
 * it, oldest first. A reader fires a Severe Blow once, on an id that follows
 * the last one it saw: an Undo prunes the log back to an older event, whose
 * `after` cannot hold the one it replaced, so it fires nothing. The order is
 * the log's own, never `at`: that is the writing client's clock, and two
 * clients' clocks do not agree.
 */
export function lastTraumaEvent(actor) {
  const log = readFlag(actor?.flags, FLAGS.eventLog);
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
 * A player character's Trauma, or null for anything else (an NPC, a hazard and
 * a familiar carry none).
 *
 * `tone` is the panel's own word for the count (`traumaTone`: steel, amber,
 * ember, red) and `penalty` whether the Trauma 3+ penalties apply, both as
 * Trueworld decides them. `base`, `drainedMax` and `ceiling` are the three
 * marks of its ceiling meter (the maximum before anything, after Drained, and
 * after Trauma too); they are null while the Bounded Vitality dial is off: the
 * character's Hit Points are then PF2e's own, and Trueworld's base maximum is
 * not the scale they are drawn on.
 *
 * @returns {{ trauma: number, traumaDoomed: number, drained: number, tone: string, penalty: boolean,
 *   base: number|null, drainedMax: number|null, ceiling: number|null,
 *   event: {id: string, reason: string, at: number, after: string[]}|null } | null}
 */
export function pcVitality(actor) {
  if (actor?.type !== "character") return null;
  const prep = PREP.get(actor) ?? derivePcPrep(actor);
  const chassis = readDials().pcHpChassis;
  return {
    trauma: prep.trauma,
    traumaDoomed: prep.traumaDoomed,
    drained: prep.drained,
    tone: traumaTone(prep.trauma),
    penalty: prep.penaltyAcSave !== 0,
    base: chassis ? prep.baseMaxHp : null,
    drainedMax: chassis ? prep.drainedMaxHp : null,
    ceiling: chassis ? prep.ceiling : null,
    event: lastTraumaEvent(actor),
  };
}

/**
 * Trueworld's Treat Wounds at a Medicine rank (PF2e's `rank` number), or null
 * while the PC rules dial is off or the rank is untrained.
 * `{ rank, dc, formula, critical }`, straight from TREAT_WOUNDS_TABLE.
 */
export function treatWoundsAt(rank) {
  if (!readDials().pcRules) return null;
  const key = RANK_KEYS[Math.trunc(Number(rank) || 0)];
  const row = key ? TREAT_WOUNDS_TABLE[key] : null;
  if (!row) return null;
  return { rank: key, dc: row.dc, formula: treatWoundsFormula(key), critical: treatWoundsFormula(key, { critical: true }) };
}

/**
 * Treat Wounds and Battle Medicine for one healer as Trueworld rolls them, one
 * row per rank they hold: `[{ rank, key, dc, formula, critical }]`. The DC is
 * always Trueworld's (checks.mjs converts it whenever the feature runs); the
 * healing is its table, with the healer's Medic Dedication and Magic Hands
 * (medicine-rules.mjs `twTreatRows`), while the PC rules dial is on, and PF2e's
 * own roll when it is off.
 */
export function treatWoundsFor(actor, rank = undefined) {
  /* `rank`: the healer's proficiency in the skill they treat with (Natural Medicine's Nature), Medicine by default */
  const healer = rank === undefined ? healerTreat(actor) : healerTreat(actor, rank);
  const tw = twTreatRows(healer);
  if (readDials().pcRules) return tw;
  return pf2eTreatRows(healer).map((r, i) => ({ ...r, dc: tw[i].dc }));
}
