/**
 * tools/trauma-fixtures.mjs — stand-in player characters for Trueworld's Trauma.
 *
 * The Resource Bars and PF2e HUD previews and checks draw Trauma, the
 * recoverable ceiling and a Severe Blow. None of them restates a rule: each
 * builds a plain actor here and reads it through the shipped seam
 * (`scripts/features/trueworld/vitality.mjs`), exactly as the features do in a
 * world. Under plain Node the Trueworld dials read as their shipped defaults
 * (Bounded Vitality and the PC rules on).
 *
 * The stand-in is a level 5 dwarf fighter with Constitution +2, whose base
 * maximum by Trueworld's own `pcBaseMaxHp` is 49.
 */
import { SUITE_ID } from "../scripts/core/const.mjs";
import * as shipped from "../scripts/features/trueworld/vitality.mjs";

/* The shipped readers, answering as a world where Trueworld is running: under
   Node nothing installs its preparation, so `live()` would say no. */
export const vitality = Object.freeze({ ...shipped, live: () => true });
/* The same readers as they answer before Trueworld's init (the GM ticked the
   feature and has not reloaded). */
export const vitalityIdle = Object.freeze({ ...shipped });

let ids = 0;

/**
 * A plain object shaped like the PF2e character Trueworld prepares.
 * `events` are log entries, oldest first: `{ id, reason, at }`.
 */
export function fakePc({ trauma = 0, traumaDoomed = 0, drained = 0, hp = null, temp = 0, level = 5, name = "Valeros", events = [], medicine = 1 } = {}) {
  const id = `pc${++ids}`;
  const actor = {
    id, uuid: `Actor.${id}`, name, type: "character",
    flags: {
      [SUITE_ID]: {
        tw: {
          trauma: { trauma, traumaDoomed, overchannelCount: 0 },
          eventLog: events.map((e) => ({ eventId: e.id, reason: e.reason ?? null, timestamp: e.at ?? 0, snapshots: [] })),
        },
      },
    },
    ancestry: { system: { hp: 10 } },
    class: { name: "Fighter", system: { hp: 10 } },
    abilities: { con: { mod: 2 } },
    items: [],
    getCondition: (slug) => (slug === "drained" && drained > 0 ? { value: drained } : null),
    getRollOptions: () => [],
    skills: { medicine: { rank: medicine } },
    _source: { system: { details: { level: { value: level } } } },
    system: { details: { level: { value: level } }, attributes: { hp: { value: 0, max: 0, temp } } },
  };
  const v = vitality.pcVitality(actor);
  /* What Trueworld's preparation writes: the prepared maximum is the ceiling. */
  actor.system.attributes.hp.max = v.ceiling;
  actor.system.attributes.hp.value = Math.max(0, Math.min(hp ?? v.ceiling, v.ceiling));
  return actor;
}

/** The stand-in and its reading in one: `{ actor, v, hp }`. */
export function traumaCase(spec = {}) {
  const actor = fakePc(spec);
  return { actor, v: vitality.pcVitality(actor), hp: actor.system.attributes.hp.value };
}
