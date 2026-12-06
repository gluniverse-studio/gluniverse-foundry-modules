/**
 * Trauma — every write the feature makes. Only a GM who sees the truth ever
 * reaches here: the authority for a damage event (damage.mjs), a GM's hand on
 * the sheet, and the rest window.
 *
 * A write is one actor update: the Trauma flag, the event log when a Trauma
 * was gained, and Hit Points brought down to a ceiling that closed in. A
 * ceiling that opens never raises Hit Points in the same update:
 * `CreaturePF2e#_preUpdate` clamps an incoming `hp.value` against the maximum
 * the actor has at that moment, which is still the old ceiling. The rest
 * therefore writes the flag first and the Hit Points after, once PF2e has
 * re-prepared the character under the new ceiling.
 *
 * Writes for one actor are queued, so two quick events are two steps.
 */

import { warn } from "../../core/const.mjs";
import { seesTruth } from "../../core/gm-authority.mjs";
import { FLAGS, TRAUMA_REASONS, flagPath, readFlag } from "./constants.mjs";
import { adjust, appendEventLog, ceilingOf, effectiveDoomed, gain, readState, restOutcome, stateValue } from "./rules.mjs";
import { conditionValue, pcVitality } from "./vitality.mjs";
import { postRestCard, postTraumaCard } from "./chat.mjs";

/** Update option on every write this feature makes. */
export const WRITE = "glTraumaWrite";

const QUEUES = new Map();
function queue(actor, fn) {
  const key = actor?.uuid ?? actor?.id;
  const prev = QUEUES.get(key) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  QUEUES.set(key, next.catch(() => {}));
  return next;
}

const int = (v, d = 0) => {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? n : d;
};
const sourceHp = (actor) => Math.max(0, int(actor?._source?.system?.attributes?.hp?.value ?? actor?.system?.attributes?.hp?.value, 0));
const newId = () => globalThis.foundry?.utils?.randomID?.(12) ?? `tr-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/**
 * Write a new Trauma state. `reason` (a TRAUMA_REASONS value) is logged as an
 * event when the state rose. Returns `{ from, to, ceiling }`.
 */
async function write(actor, to, { reason = null } = {}) {
  const from = readState(actor.flags);
  const v = pcVitality(actor);
  const ceiling = ceilingOf(v.drainedMax, to.trauma);
  const rose = to.trauma > from.trauma || to.traumaDoomed > from.traumaDoomed;
  const update = { [flagPath(FLAGS.trauma)]: stateValue(from.raw, to) };
  if (rose && reason) {
    const log = readFlag(actor.flags, FLAGS.eventLog);
    update[flagPath(FLAGS.eventLog)] = appendEventLog(Array.isArray(log) ? log : [], { eventId: newId(), timestamp: Date.now(), reason });
  }
  const hp = sourceHp(actor);
  if (hp > ceiling) update["system.attributes.hp.value"] = ceiling;
  await actor.update(update, { [WRITE]: true });
  return { from, to, ceiling, base: v.base };
}

const cardModel = (actor, res, extra = {}) => ({
  name: actor.name,
  trauma: res.to.trauma,
  traumaDoomed: res.to.traumaDoomed,
  ceiling: res.ceiling,
  base: res.base,
  effectiveDoomed: effectiveDoomed(conditionValue(actor, "doomed"), res.to.traumaDoomed),
  ...extra,
});

/** One Trauma from a damage event, on the authority's client (damage.mjs). */
export function recordGain(actor, reason) {
  return queue(actor, async () => {
    if (actor?.type !== "character") return null;
    const next = gain(readState(actor.flags));
    const res = await write(actor, { trauma: next.trauma, traumaDoomed: next.traumaDoomed }, { reason });
    await postTraumaCard(cardModel(actor, res, { reason, overflow: next.overflow }));
    return res;
  });
}

/** A GM's hand on the sheet: +1 or −1 (or any step). */
export function adjustTrauma(actor, delta) {
  if (!seesTruth() || actor?.type !== "character" || !int(delta)) return Promise.resolve(null);
  return queue(actor, async () => {
    const from = readState(actor.flags);
    const to = adjust(from, delta);
    if (to.trauma === from.trauma && to.traumaDoomed === from.traumaDoomed) return null;
    const res = await write(actor, to, { reason: TRAUMA_REASONS.gm });
    const overflow = to.traumaDoomed > from.traumaDoomed;
    await postTraumaCard(cardModel(actor, res, { reason: TRAUMA_REASONS.gm, overflow, cleared: delta < 0 }));
    return res;
  });
}

/**
 * The rest. `actors` are the characters resting; `site` "haven" or "camp";
 * `patient` the id of Camp Surgery's patient (Camp only) and `degree` what the
 * GM recorded for it.
 *
 *   1. PF2e's own Rest for the Night, for everyone resting, without its
 *      dialog: spell slots, Focus, conditions (Drained and Doomed go down by
 *      one there, never Trauma-Doomed), wands, daily items, its chat cards.
 *   2. The Trauma change, per character.
 *   3. Hit Points to the new maximum, once PF2e has prepared it.
 */
export async function rest(actors, { site = "camp", patient = null, degree = "none" } = {}) {
  if (!seesTruth()) return [];
  const pcs = (actors ?? []).filter((a) => a?.type === "character");
  if (!pcs.length) return [];
  const pf2eRest = globalThis.game?.pf2e?.actions?.restForTheNight;
  if (typeof pf2eRest === "function") {
    try {
      await pf2eRest({ actors: pcs, skipDialog: true });
    } catch (error) {
      warn("trauma | PF2e's Rest for the Night failed; Trauma is rested anyway", error);
    }
  }
  const rows = [];
  for (const actor of pcs) {
    const surgery = site === "camp" && patient && actor.id === patient ? degree : "none";
    const row = await queue(actor, async () => {
      const from = readState(actor.flags);
      const to = restOutcome({ site, ...from, surgery });
      if (to.trauma !== from.trauma || to.traumaDoomed !== from.traumaDoomed) await write(actor, to);
      /* PF2e has re-prepared the character: its maximum is the new ceiling. */
      const max = int(actor.system?.attributes?.hp?.max, 0);
      if (max > 0 && sourceHp(actor) < max) await actor.update({ "system.attributes.hp.value": max }, { [WRITE]: true });
      return { name: actor.name, from: from.trauma, to: to.trauma, tdFrom: from.traumaDoomed, tdTo: to.traumaDoomed, hp: sourceHp(actor), ceiling: max, surgery };
    });
    rows.push(row);
  }
  await postRestCard({ site, rows });
  return rows;
}

/** The player characters a rest offers: the party's members, else every character a player owns. */
export function restingCandidates() {
  const party = globalThis.game?.actors?.party?.members?.filter?.((a) => a?.type === "character");
  if (party?.length) return party;
  return (globalThis.game?.actors?.filter?.((a) => a?.type === "character" && a.hasPlayerOwner) ?? []);
}

