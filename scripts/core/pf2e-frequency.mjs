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
 *     player typing a value into the sheet's uses field keeps it;
 *   - when an encounter starts, every combatant's turn and round
 *     frequencies are refilled (`refillUpdates`, written by the active GM
 *     from `updateCombat`), so a use spent out of combat (the sheet, a
 *     macro) or in the last fight is back for round 1, reactions included.
 *
 * Longer frequencies (per minute, hour, day) are real out of combat too and
 * are never touched.
 *
 * Pure apart from `actorInCombat`, which reads `game.combats`, and
 * `installFrequencyHold`, which wires the hooks.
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

/** The item updates that refill `actor`'s turn and round frequencies
 *  (its actions and feats), one per item that is not full. */
export function refillUpdates(actor) {
  const items = [...(actor?.itemTypes?.action ?? []), ...(actor?.itemTypes?.feat ?? [])];
  const out = [];
  for (const i of items) {
    const f = i?.system?.frequency;
    if (!combatFrequency(f)) continue;
    const max = Number(f.max);
    if (!Number.isFinite(max) || max <= 0 || Number(f.value) >= max) continue;
    out.push({ _id: i.id, "system.frequency.value": max });
  }
  return out;
}

/** The option an encounter's first update carries to every client. */
export const START_OPTION = "glFreqRefill";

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

/* The HUD's uses in flight, one token each, by item uuid (this client
   only: PF2e writes the drop on the client that pressed). Each use holds
   ONE write of the frequency's value, PF2e's drop, which comes first in
   its use: the first such write takes the oldest token, so a second use
   holds its own drop and a write after the drop (a value typed into the
   sheet) is kept. */
const held = new Map();

/** Run `use` (the HUD's use of `item`: PF2e's `rollItemMacro`) with its
 *  frequency held: out of combat the drop it writes is not kept. */
export async function useHeld(item, use) {
  const id = item?.uuid;
  if (!id) return use();
  const token = {};
  held.set(id, [...(held.get(id) ?? []), token]);
  try { return await use(); } finally {
    const left = (held.get(id) ?? []).filter((x) => x !== token);
    if (left.length) held.set(id, left); else held.delete(id);
  }
}

/** Take the oldest hold on `item` for an update that writes its
 *  frequency's value. True when there was one. */
const takeHold = (item, changes) => {
  const f = changes?.system?.frequency;
  const list = held.get(item?.uuid);
  if (!list?.length || !f || typeof f !== "object" || !("value" in f)) return false;
  list.shift();
  if (!list.length) held.delete(item.uuid);
  return true;
};

let installed = false;
/** Wire `holdsUse` to `preUpdateItem`, once, for the items `useHeld` holds;
 *  and the refill to an encounter's start. */
export function installFrequencyHold() {
  if (installed) return;
  installed = true;
  /* the start is told on the client that starts it (round 0 → 1) and rides
     the update's options to every client; the active GM writes */
  Hooks.on("preUpdateCombat", (combat, changes, options) => {
    /* by id: a batch shares one options object across its combats */
    if (!combat?.started && Number(changes?.round) >= 1) options[START_OPTION] = [...(options[START_OPTION] ?? []), combat.id];
  });
  Hooks.on("updateCombat", (combat, _changes, options) => {
    if (!options?.[START_OPTION]?.includes?.(combat?.id) || !game.user?.isActiveGM) return;
    refillCombatants(combat);
  });
  Hooks.on("preUpdateItem", (item, changes) => {
    try { if (item?.actor && takeHold(item, changes)) holdsUse(item, changes, actorInCombat(item.actor)); } catch (e) { warn("frequency hold", e); }
  });
}

/** Refill every combatant's turn and round frequencies, once per actor.
 *  Every batch is read before the first write: an actor read after an
 *  await could have spent a use in round 1 that the refill then hands back. */
function refillCombatants(combat) {
  const batches = new Map();
  for (const cb of combat?.combatants ?? []) {
    const a = cb?.actor;
    if (!a || batches.has(a.uuid)) continue;
    batches.set(a.uuid, [a, refillUpdates(a)]);
  }
  for (const [a, updates] of batches.values()) {
    if (updates.length) a.updateEmbeddedDocuments("Item", updates).catch((e) => warn("frequency refill", a.name, e));
  }
}
