/**
 * tools/trauma-fixtures.mjs — stand-in player characters for Trauma.
 *
 * The Resource Bars and PF2e HUD previews and checks draw Trauma, the
 * recoverable ceiling and a Severe Blow, and tools/trauma-check.mjs drives the
 * feature itself. None of them restates a rule: each builds a plain actor
 * here, prepares it through the shipped seam (`sealPrepared` in
 * `scripts/features/trauma/vitality.mjs`, what the feature's wrapper runs
 * after PF2e's own preparation) and reads it back through `pcVitality`,
 * exactly as the features do in a world.
 *
 * The stand-in is a level 5 fighter whose whole maximum is 49: PF2e's
 * prepared maximum is 49 less Drained × 5, which is what PF2e's Drained does.
 */
import { SUITE_ID } from "../scripts/core/const.mjs";
import * as shipped from "../scripts/features/trauma/vitality.mjs";

/* The shipped readers, answering as a world where Trauma is running: under
   Node nothing installs its preparation, so `live()` would say no. */
export const vitality = Object.freeze({ ...shipped, live: () => true });
/* The same readers as they answer before the feature's init (the GM ticked
   it and has not reloaded). */
export const vitalityIdle = Object.freeze({ ...shipped, live: () => false });

/** The stand-in's whole maximum and level. */
export const WHOLE_MAX = 49;
export const LEVEL = 5;

let ids = 0;

/**
 * A plain object shaped like a PF2e character, prepared as the feature
 * prepares it. `events` are log entries, oldest first: `{ id, reason, at }`.
 * `doomed` is the Doomed condition; `dying` the Dying one.
 */
export function fakePc({ trauma = 0, traumaDoomed = 0, drained = 0, doomed = 0, dying = 0, hp = null, temp = 0, level = LEVEL, name = "Valeros", events = [], medicine = 1, whole = WHOLE_MAX } = {}) {
  const id = `pc${++ids}`;
  const conds = { drained, doomed, dying };
  const drainedMax = Math.max(1, whole - drained * Math.max(1, level));
  const value = hp ?? drainedMax;
  const actor = {
    id, uuid: `Actor.${id}`, name, type: "character", level,
    flags: {
      [SUITE_ID]: {
        tw: {
          trauma: { trauma, traumaDoomed, overchannelCount: 0 },
          eventLog: events.map((e) => ({ eventId: e.id, reason: e.reason ?? null, timestamp: e.at ?? 0 })),
        },
      },
    },
    items: [],
    getCondition: (slug) => (conds[slug] > 0 ? { value: conds[slug] } : null),
    getRollOptions: () => [],
    skills: { medicine: { rank: medicine } },
    _source: { system: { details: { level: { value: level } }, attributes: { hp: { value, temp } } } },
    system: {
      details: { level: { value: level } },
      attributes: {
        hp: { value: Math.min(value, drainedMax), max: drainedMax, temp },
        /* What CreaturePF2e#prepareDerivedData leaves: doomed already off the dying maximum. */
        doomed: { value: doomed, max: 4 },
        dying: { value: Math.min(dying, 4 - doomed), max: 4 - doomed, recoveryDC: 10 },
      },
    },
  };
  shipped.sealPrepared(actor);
  return actor;
}

/** The stand-in and its reading in one: `{ actor, v, hp }`. */
export function traumaCase(spec = {}) {
  const actor = fakePc(spec);
  return { actor, v: vitality.pcVitality(actor), hp: actor.system.attributes.hp.value };
}
