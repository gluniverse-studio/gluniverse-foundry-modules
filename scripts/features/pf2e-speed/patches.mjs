/**
 * Work PF2e repeats without needing to. Written against PF2e 8.7.2; every patch calls the system's own code for
 * anything it doesn't recognise.
 */
import { MIXED, registerWrapper } from "../../core/wrapper.mjs";
import { ResetQueue } from "./reset-queue.mjs";
import { patchSiblingRules } from "./styles.mjs";

const queue = new ResetQueue();

/** Does this combat update carry nothing but other packages' flags? None of them reach an actor's data. */
export function onlyForeignFlags(changed) {
  const keys = Object.keys(changed ?? {}).filter((k) => k !== "_id" && k !== "_stats");
  if (!keys.length) return false;
  return keys.every((k) => {
    if (k === "flags") {
      const scopes = Object.keys(changed.flags ?? {});
      return scopes.length > 0 && scopes.every((s) => s !== "pf2e" && s !== "core" && s !== "system");
    }
    return k.startsWith("flags.") && !/^flags\.(pf2e|core|system)(\.|$)/.test(k);
  });
}

/** Every actor PF2e rebuilds for an encounter: combatants, the tokens they stand for, and familiars. */
function encounterActors(combat) {
  const actors = new Set();
  for (const combatant of combat.combatants) {
    const actor = combatant.actor;
    for (const a of [actor, ...combatant.tokens.map((t) => t.actor), actor?.isOfType?.("character") ? actor.familiar : null]) {
      if (a) actors.add(a);
    }
  }
  return actors;
}

/** The ones someone is looking at or about to act with. */
function wantedNow(combat) {
  const wanted = new Set([game.user.character, combat.combatant?.actor,
    combat.combatants.get(combat.previous?.combatantId)?.actor]);
  for (const token of canvas.tokens?.controlled ?? []) wanted.add(token.actor);
  return wanted;
}

function patchEncounterResets() {
  const target = "CONFIG.Combat.documentClass.prototype";
  let skip = false;
  registerWrapper(`${target}._onUpdate`, function (wrapped, changed, ...rest) {
    const outer = skip;
    skip = onlyForeignFlags(changed);
    try { return wrapped(changed, ...rest); }
    finally { skip = outer; }
  }, MIXED);

  registerWrapper(`${target}.resetActors`, async function () {
    if (skip) return;
    const wanted = wantedNow(this);
    const actors = encounterActors(this);
    for (const actor of actors) {
      if (wanted.has(actor) || Object.values(actor.apps ?? {}).some((app) => app.rendered)) actor.reset();
      else queue.add(actor);
    }
    game.pf2e.effectPanel.refresh();
    const tokens = new Set();
    for (const actor of actors) for (const token of actor.getActiveTokens(true, true)) tokens.add(token);
    for (const token of tokens) token.checkAuras();
  }, MIXED);
}

/**
 * Closing a sheet submits it, and PF2e rebuilds a full copy of the actor to read that copy's roll options. When
 * nothing changed those are the actor's own, so the actor stands in for that one copy. Rule elements still run.
 */
function patchUnchangedUpdates() {
  const standIn = new WeakSet();
  registerWrapper("CONFIG.Actor.documentClass.prototype.clone", function (wrapped, data, context) {
    if (context?.keepId && standIn.delete(this)) return this;
    return wrapped(data, context);
  }, MIXED);

  registerWrapper("CONFIG.Actor.documentClass.updateDocuments", async function (wrapped, updates = [], operation = {}) {
    const update = updates.length === 1 && !operation?.pack ? updates[0] : null;
    const actor = update ? operation?.parent?.actor ?? game.actors.get(String(update._id)) : null;
    if (!actor || !isUnchanged(actor, update)) return wrapped(updates, operation);
    standIn.add(actor);
    try { return await wrapped(updates, operation); }
    finally { standIn.delete(actor); }
  }, MIXED);
}

function isUnchanged(actor, update) {
  try {
    const diff = actor.updateSource(foundry.utils.deepClone(update), { dryRun: true });
    return Object.keys(diff).every((k) => k === "_id");
  } catch {
    return false; // The real update reports what is wrong with it.
  }
}

/**
 * PF2e names weapons, armor and shields from their runes, but only while they carry their base type's plain name.
 * It merges two lists of every base weapon and shield before it checks that. This checks first.
 */
export function keepsOwnName(item, config, localize) {
  const type = item.type;
  if (type !== "weapon" && type !== "armor" && type !== "shield") return false;
  const base = item.baseType;
  if (!base || item.isSpecific) return true;
  const lists = type === "armor" ? [config.baseArmorTypes]
    : type === "shield" ? [config.baseShieldTypes] : [config.baseShieldTypes, config.baseWeaponTypes];
  const list = lists.find((l) => l && base in l);
  return !list || item._source.name !== localize(list[base] ?? "");
}

function patchItemNames() {
  registerWrapper("game.pf2e.system.generateItemName", function (wrapped, item) {
    if (keepsOwnName(item, CONFIG.PF2E, (key) => game.i18n.localize(key))) return item.name;
    return wrapped(item);
  }, MIXED);
}

/** Install what this system version has; a missing target leaves that one part to PF2e. */
export function installPatches() {
  for (const patch of [patchEncounterResets, patchUnchangedUpdates, patchItemNames, () => patchSiblingRules()]) {
    try { patch(); }
    catch (error) { console.warn(`GLUniverse | Faster PF2e: ${patch.name} left to the system.`, error); }
  }
}
