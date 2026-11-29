/**
 * Creature Scale — the gate and the per-actor cache.
 *
 * `mayRead(user)` is the ONE question every surface asks: the feature is on
 * and the viewer sees the truth (`seesTruth`, which is `isGM` minus the
 * stream login — that login holds GM rights and the table watches it).
 * Never `game.user.isGM`.
 *
 * Nothing about the scale is ever written: no flag, no world setting, no
 * socket, no chat, no Creaturedex ledger. A model lives in this client's
 * memory only, keyed by actor uuid, and is dropped when the actor or one of
 * its items changes.
 */

import { SUITE_ID } from "../../core/const.mjs";
import { Suite } from "../../core/registry.mjs";
import { seesTruth } from "../pf2e-odds/view.mjs";
import { FEATURE_ID } from "./const.mjs";
import { judge } from "./judge.mjs";
import { snapshotOf } from "./snapshot.mjs";

const cache = new Map();
/** A cached unlinked token's world actor id, by the token actor's uuid. */
const bases = new Map();

export function featureOn() {
  try { return !!Suite.enabled(FEATURE_ID); } catch { return false; }
}

/** May this user see a creature's scale at all? */
export function mayRead(user = game.user) {
  if (!featureOn()) return false;
  try { return seesTruth(user); } catch { return false; }
}

/** A client setting of this feature, read defensively. */
export function setting(key, fallback) {
  try { return game.settings.get(SUITE_ID, key); } catch { return fallback; }
}

/**
 * The model of an NPC, or null (not an NPC, gate closed, nothing written yet).
 * @returns {Promise<object|null>}
 */
export async function scaleFor(actor) {
  if (!actor || actor.type !== "npc" || !mayRead()) return null;
  const key = actor.uuid;
  if (cache.has(key)) return cache.get(key);
  const pending = snapshotOf(actor).then(judge).catch((error) => {
    console.warn(`${SUITE_ID} | pf2e-scale | could not read ${actor.name}`, error);
    return null;
  });
  cache.set(key, pending);
  if (actor.isToken) bases.set(key, actor.token?.actorId ?? null);
  return pending;
}

/**
 * Drop one actor's model. A world actor also drops its unlinked tokens':
 * Foundry refreshes those through `_onUpdateBaseActor`, which fires no hook
 * for them, and they are cached under their own uuids.
 */
export function forget(actor) {
  if (!actor?.uuid) return;
  cache.delete(actor.uuid);
  bases.delete(actor.uuid);
  if (actor.isToken) return;
  for (const [key, id] of bases) {
    if (id === actor.id) { cache.delete(key); bases.delete(key); }
  }
}

export function forgetAll() { cache.clear(); bases.clear(); }

/** Drop a model whenever its actor, or one of its items, changes. */
export function wireCache() {
  const byActor = (doc) => forget(doc);
  const byItem = (item) => forget(item?.parent ?? item?.actor);
  Hooks.on("updateActor", byActor);
  Hooks.on("deleteActor", byActor);
  Hooks.on("createItem", byItem);
  Hooks.on("updateItem", byItem);
  Hooks.on("deleteItem", byItem);
  /* an effect can change a strike's formula */
  Hooks.on("createActiveEffect", byItem);
  Hooks.on("updateActiveEffect", byItem);
  Hooks.on("deleteActiveEffect", byItem);
}
