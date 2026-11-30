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
 *   - a use the HUD makes out of combat spends nothing (`useHeld` around
 *     the use, `holdsUse` from `preUpdateItem`): the drop PF2e writes is
 *     taken out of that update, so a use out of a fight never leaves it
 *     spent for the next one. Only the HUD's own uses are held: a GM or a
 *     player typing a value into the sheet's uses field keeps it.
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


/**
 * `preUpdateItem`: an update that spends a turn or round frequency on a
 * character who is not in an encounter spends nothing. Mutates `changes`
 * (drops the value) and says whether it did. A raise, or any other field of
 * the update, goes through.
 */
export function holdsUse(item, changes, inCombat) {
  if (inCombat || !combatFrequency(item?.system?.frequency)) return false;
  /* Foundry hands preUpdate the update expanded, so the value is nested */
  const f = changes?.system?.frequency;
  if (!f || typeof f !== "object" || !("value" in f)) return false;
  const now = Number(item.system.frequency.value ?? item.system.frequency.max);
  if (!(Number(f.value) < now)) return false;
  delete f.value;
  if (!Object.keys(f).length) delete changes.system.frequency;
  if (!Object.keys(changes.system).length) delete changes.system;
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

/* the items the HUD is using right now, by uuid (this client only: PF2e
   writes the drop on the client that pressed) */
const held = new Set();

/** Run `use` (the HUD's use of `item`: PF2e's `rollItemMacro`) with its
 *  frequency held: out of combat the drop it writes is not kept. */
export async function useHeld(item, use) {
  const id = item?.uuid;
  if (!id || held.has(id)) return use();
  held.add(id);
  try { return await use(); } finally { held.delete(id); }
}

let installed = false;
/** Wire `holdsUse` to `preUpdateItem`, once, for the items `useHeld` holds. */
export function installFrequencyHold() {
  if (installed) return;
  installed = true;
  Hooks.on("preUpdateItem", (item, changes) => {
    try { if (item?.actor && held.has(item.uuid)) holdsUse(item, changes, actorInCombat(item.actor)); } catch (e) { warn("frequency hold", e); }
  });
}
