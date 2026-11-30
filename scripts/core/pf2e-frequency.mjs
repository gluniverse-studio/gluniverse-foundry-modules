/**
 * PF2e frequencies that refill every turn or round ("once per round", Shift
 * Immanence, Flurry of Blows' "once per turn") are counted only while the
 * character is in a started encounter.
 *
 * PF2e spends a use on every `createUseActionMessage` and refills it only at
 * the start of the character's turn in combat (`ActorPF2e#recharge`), so out
 * of combat one use reads "spent" until the next fight or a rest. There are
 * no rounds out of combat: a reaper moves the spark as often as the scene
 * asks. So:
 *
 *   - a reader shows a turn or round frequency as full while the character
 *     is not in an encounter (`freqLeft`);
 *   - a use out of combat spends nothing (`holdsUse`, from `preUpdateItem`):
 *     the drop PF2e writes is taken out of the update, so a use out of a
 *     fight never leaves it spent for the next one.
 *
 * Longer frequencies (per minute, hour, day) are real out of combat too and
 * are never touched.
 *
 * Pure apart from `actorInCombat`, which reads `game.combats`, and
 * `installFrequencyHold`, which wires the hook.
 */

import { warn } from "./const.mjs";

/** The periods a turn of combat measures. */
export const COMBAT_PERS = Object.freeze(["turn", "round"]);

/** Does frequency `f` (an item's `system.frequency`) refill each turn or round? */
export const combatFrequency = (f) => !!f && COMBAT_PERS.includes(String(f.per ?? ""));

/** The uses left of frequency `f` for a reader: its value, or its max while
 *  a turn or round frequency is out of combat. Null with no max. */
export function freqLeft(f, inCombat) {
  const max = Number(f?.max);
  if (!Number.isFinite(max) || max <= 0) return null;
  if (!inCombat && combatFrequency(f)) return max;
  const v = Number(f.value);
  return Math.max(0, Math.min(max, Number.isFinite(v) ? v : max));
}

/** The value an update would write to an item's frequency, or undefined. */
const writtenValue = (changes) => {
  if (!changes || typeof changes !== "object") return undefined;
  if ("system.frequency.value" in changes) return changes["system.frequency.value"];
  const s = changes.system;
  if (s && typeof s === "object") {
    if ("frequency.value" in s) return s["frequency.value"];
    if (s.frequency && typeof s.frequency === "object" && "value" in s.frequency) return s.frequency.value;
  }
  return undefined;
};

const dropValue = (changes) => {
  delete changes["system.frequency.value"];
  const s = changes.system;
  if (!s || typeof s !== "object") return;
  delete s["frequency.value"];
  if (s.frequency && typeof s.frequency === "object") {
    delete s.frequency.value;
    if (!Object.keys(s.frequency).length) delete s.frequency;
  }
  if (!Object.keys(s).length) delete changes.system;
};

/**
 * `preUpdateItem`: an update that spends a turn or round frequency on a
 * character who is not in an encounter spends nothing. Mutates `changes`
 * (drops the value) and says whether it did. A raise, or any other field of
 * the update, goes through.
 */
export function holdsUse(item, changes, inCombat) {
  if (inCombat || !combatFrequency(item?.system?.frequency)) return false;
  const next = writtenValue(changes);
  if (next === undefined) return false;
  const now = Number(item.system.frequency.value ?? item.system.frequency.max);
  if (!(Number(next) < now)) return false;
  dropValue(changes);
  return true;
}

/** Is `actor` a combatant of a started encounter (any scene)? */
export function actorInCombat(actor, combats = globalThis.game?.combats) {
  if (!actor) return false;
  for (const c of combats ?? []) {
    if (!c?.started) continue;
    for (const cb of c.combatants ?? []) {
      const a = cb?.actor;
      if (a && (a === actor || (a.uuid && a.uuid === actor.uuid))) return true;
    }
  }
  return false;
}

let installed = false;
/** Wire `holdsUse` to `preUpdateItem`, once. On every client: the update
 *  is stripped on the client that writes it (the rail, the sheet, a macro). */
export function installFrequencyHold() {
  if (installed) return;
  installed = true;
  Hooks.on("preUpdateItem", (item, changes) => {
    try { if (item?.actor) holdsUse(item, changes, actorInCombat(item.actor)); } catch (e) { warn("frequency hold", e); }
  });
}
