/**
 * Solo Monsters — reading what happened off PF2e.
 *
 * Two clients, two jobs (Trauma's pattern, docs/TRAUMA.md):
 *
 *   DAMAGING client. PF2e's `applyDamage` is wrapped on NPCs to learn what the
 *     damage was made of (the DamageRoll's instances: their types and
 *     totals), whether it was a critical, and which chat message it came
 *     from. PF2e then writes Hit Points with `actor.update(…, { damageTaken })`;
 *     on `preUpdateActor`, on this client only, that update is TAGGED
 *     (`options.glSolo`). A bar drag or a typed HP change carries a number,
 *     not a roll, so it has no types and hits no damage weak point.
 *
 *   AUTHORITY (`isAuthority()`: the designated GM who sees the truth). The one
 *     writer. It reads the tag on `updateActor` when PF2e's `damageTaken` is
 *     above 0; it reads attacks, checks and saves aimed at a solo off their
 *     chat messages once the dice have landed (`diceSettled`); it reads
 *     conditions on `createItem`; it notices a solo's ability being used
 *     (recharge, states) from the ability's own chat card; and it enters a
 *     phase when the Hit Points cross its threshold.
 *
 * Every decision is rules.mjs; this file only turns PF2e into events.
 */

import { warn } from "../../core/const.mjs";
import { diceSettled } from "../../core/dice-wait.mjs";
import { isAuthority, seesTruth } from "../../core/gm-authority.mjs";
import { MIXED, registerWrapper } from "../../core/wrapper.mjs";
import { ACTION_WINDOW_MS } from "./constants.mjs";
import { abilityFor, slug } from "./profile.mjs";
import { hitsFor, phasesDue, roundsLeft, statesAfterUse } from "./rules.mjs";
import {
  PHASE_WRITE, appliedOf, combatantsOf, currentTurnKey, enterPhase, hpOf, isSolo, liveOf, mutateLive, profileOf, recordHits, rollRecharge, undoPhase, whisperGMs,
} from "./store.mjs";

export const DAMAGE_TARGET = "CONFIG.PF2E.Actor.documentClasses.npc.prototype.applyDamage";
const TAG = "glSolo";
const CLICK_WINDOW_MS = 4000;

let _active = () => false;
let _automation = () => true;

const L = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

/* ── The message a damage application came from ──────────────────────── */

let LAST_CLICK = null;

function noteClick(event) {
  const li = event?.target?.closest?.("[data-message-id]");
  if (li?.dataset?.messageId) LAST_CLICK = { id: li.dataset.messageId, at: Date.now() };
}

function clickedMessage(now = Date.now()) {
  if (!LAST_CLICK || now - LAST_CLICK.at > CLICK_WINDOW_MS) return null;
  return game.messages?.get?.(LAST_CLICK.id) ?? null;
}

const ctxOf = (m) => m?.flags?.pf2e?.context ?? null;
const originUuid = (m) => m?.flags?.pf2e?.origin?.uuid ?? null;
const speakerActorId = (m) => m?.speaker?.actor ?? null;
const refMatches = (ref, actor) => {
  if (!ref || !actor) return false;
  const u = typeof ref === "string" ? ref : ref.uuid ?? ref.id ?? null;
  return !!u && (u === actor.uuid || u === actor.id || `Actor.${u}` === actor.uuid || (actor.isToken && (u === actor.token?.uuid || u === `Actor.${actor.id}`)));
};
const targetsActor = (m, actor) => refMatches(ctxOf(m)?.target?.actor, actor) || refMatches(ctxOf(m)?.target?.token, actor?.token);

/**
 * The action a message belongs to, for the one-pip cap: a damage roll
 * belongs to the attack it followed (same attacker, same item, same target,
 * within ACTION_WINDOW_MS), and a save's damage to the solo's own save
 * against the same origin (so a critically failed Reflex and the Fireball's
 * damage are one action); anything else is its own action.
 */
let LOOSE = 0;

export function actionKeyOf(message, actor, { messages = null, now = Date.now() } = {}) {
  // No message: its own action, however close another one lands.
  if (!message) return `dmg:${now}:${++LOOSE}`;
  const ctx = ctxOf(message);
  if (ctx?.type !== "damage-roll") return `msg:${message.id}`;
  const origin = originUuid(message);
  const speaker = speakerActorId(message);
  const fromSave = ctx.sourceType === "save";
  const list = messages ?? game.messages?.contents ?? [];
  const at = Number(message.timestamp) || now;
  for (let i = list.length - 1; i >= 0 && i >= list.length - 60; i--) {
    const m = list[i];
    if (!m || m.id === message.id) continue;
    const c = ctxOf(m);
    if (fromSave) {
      if (c?.type !== "saving-throw" || !origin || originUuid(m) !== origin || !refMatches(c.actor, actor)) continue;
      if (Math.abs(at - (Number(m.timestamp) || at)) > ACTION_WINDOW_MS) continue;
      return `msg:${m.id}`;
    }
    if (c?.type !== "attack-roll") continue;
    if (originUuid(m) !== origin || speakerActorId(m) !== speaker) continue;
    if (Math.abs(at - (Number(m.timestamp) || at)) > ACTION_WINDOW_MS) continue;
    if (actor && !targetsActor(m, actor)) continue;
    return `msg:${m.id}`;
  }
  return `msg:${message.id}`;
}

/** Was the solo's own save against this damage a critical failure? (A basic save's card carries no degree.) */
function linkedCritFailSave(message, actor) {
  const ctx = ctxOf(message);
  if (ctx?.type !== "damage-roll" || ctx.sourceType !== "save") return false;
  const origin = originUuid(message);
  if (!origin) return false;
  const list = game.messages?.contents ?? [];
  const at = Number(message.timestamp) || Date.now();
  for (let i = list.length - 1; i >= 0 && i >= list.length - 60; i--) {
    const m = list[i];
    const c = ctxOf(m);
    if (c?.type !== "saving-throw" || originUuid(m) !== origin) continue;
    if (!refMatches(c.actor, actor)) continue;
    if (Math.abs(at - (Number(m.timestamp) || at)) > ACTION_WINDOW_MS) continue;
    return c.outcome === "criticalFailure";
  }
  return false;
}

/** What one application was made of: its types (instances that dealt something) and whether it was a critical. */
export function damageTag(args, message, actor) {
  const roll = args?.damage;
  const instances = Array.isArray(roll?.instances) ? roll.instances : [];
  const types = [...new Set(instances.filter((i) => Number(i?.total ?? 1) > 0).map((i) => slug(i?.type ?? i?.damageType)).filter(Boolean))];
  const ctx = ctxOf(message);
  const crit = roll?.options?.degreeOfSuccess === 3
    || (args?.outcome === "criticalSuccess" && ctx?.type !== "saving-throw")
    || (args?.outcome === "criticalFailure" && ctx?.sourceType === "save")
    || linkedCritFailSave(message, actor);
  return { types, crit: !!crit, messageId: message?.id ?? null, key: actionKeyOf(message, actor) };
}

/* ── Damaging client ─────────────────────────────────────────────────── */

const IN_FLIGHT = new Map();

async function applyDamageWrapper(wrapped, args = {}, ...rest) {
  const actor = this;
  if (!_active() || actor?.type !== "npc" || !isSolo(actor)) return wrapped(args, ...rest);
  let tag = null;
  try {
    tag = damageTag(args, clickedMessage(), actor);
  } catch (error) {
    warn("pf2e-solo | could not read the damage", error);
  }
  IN_FLIGHT.set(actor.uuid, tag);
  try {
    return await wrapped(args, ...rest);
  } finally {
    IN_FLIGHT.delete(actor.uuid);
  }
}

function onPreUpdateActor(actor, changes, options, userId) {
  if (!_active() || actor?.type !== "npc" || !options || typeof options.damageTaken !== "number") return;
  if (userId && userId !== game.user?.id) return;
  const tag = IN_FLIGHT.get(actor.uuid);
  if (tag) options[TAG] = tag;
}

/* ── Authority: hits ─────────────────────────────────────────────────── */

const SHADOW = new Map();
const seed = (actor) => { if (actor?.uuid && isSolo(actor)) SHADOW.set(actor.uuid, hpOf(actor)?.value ?? 0); };

function seedAll() {
  for (const a of game.actors ?? []) seed(a);
  for (const c of game.combat?.combatants ?? []) seed(c.actor);
}

async function decideFor(actor, event) {
  const profile = profileOf(actor);
  for (const combatant of combatantsOf(actor)) {
    await recordHits(combatant, (live) => hitsFor(profile, live, event), { note: event.note ?? "" });
  }
}

async function onUpdateActor(actor, changes, options, userId) {
  if (!_active() || actor?.type !== "npc" || !isSolo(actor)) return;
  const hpChange = changes?.system?.attributes?.hp?.value;
  if (hpChange === undefined) return;
  const after = Math.max(0, Math.trunc(Number(hpChange) || 0));
  const recorded = SHADOW.get(actor.uuid);
  SHADOW.set(actor.uuid, after);
  if (options?.[PHASE_WRITE] || !isAuthority() || !_automation()) return;
  const taken = typeof options?.damageTaken === "number" ? options.damageTaken : 0;
  const before = recorded ?? after + Math.max(0, taken);

  const tag = options?.[TAG];
  if (taken > 0 && !options.damageUndo && tag?.types?.length && combatantsOf(actor).length) {
    try {
      await decideFor(actor, { kind: "damage", types: tag.types, crit: tag.crit, key: tag.key, note: L("GLSOLO.log.damage", { types: tag.types.join(", ") }) });
    } catch (error) {
      warn("pf2e-solo | could not judge a damage event", error);
    }
  }

  try {
    const due = phasesDue(profileOf(actor), appliedOf(actor), { before, after, max: hpOf(actor)?.max ?? 0 });
    for (const id of due.enter) await enterPhase(actor, id);
    // undoPhase takes only the newest phase, so leave newest first.
    const order = appliedOf(actor).map((e) => e.phase);
    for (const id of [...due.leave].sort((a, b) => order.indexOf(b) - order.indexOf(a))) await undoPhase(actor, id);
  } catch (error) {
    warn("pf2e-solo | could not change phase", error);
  }
}

/* ── Authority: messages ─────────────────────────────────────────────── */

const SEEN = new Set();

/** The event a check message is, from the solo's side, or null. Pure but for `actorOf`. */
export function eventFromMessage(message, solo) {
  const ctx = ctxOf(message);
  if (!ctx || !solo) return null;
  const options = Array.isArray(ctx.options) ? ctx.options : [];
  const degree = ctx.outcome ?? null;
  if (!degree) return null;
  const key = `msg:${message.id}`;
  if (ctx.type === "attack-roll" && targetsActor(message, solo)) {
    return { kind: "strike", range: options.includes("item:ranged") ? "ranged" : "melee", degree, key, note: L("GLSOLO.log.strike") };
  }
  if (["skill-check", "perception-check", "check", "flat-check"].includes(ctx.type) && targetsActor(message, solo)) {
    const actions = options.filter((o) => typeof o === "string" && o.startsWith("action:")).map((o) => o.slice(7).split(":")[0]);
    const skill = (Array.isArray(ctx.domains) ? ctx.domains : []).find((d) => CONFIG.PF2E?.skills?.[d]) ?? "";
    return { kind: "check", actions, skill, degree, key, note: actions[0] ? L("GLSOLO.log.action", { action: actions[0] }) : L("GLSOLO.log.check") };
  }
  if (ctx.type === "saving-throw" && refMatches(ctx.actor, solo)) {
    const save = ["fortitude", "reflex", "will"].find((s) => (ctx.domains ?? []).includes(s) || options.includes(s)) ?? "";
    return { kind: "save", save, degree, key, note: L("GLSOLO.log.save", { save }) };
  }
  return null;
}

/** May this message speak for what happened to the solo? A GM's always; a player's only for their own actor. */
function authorVouches(message) {
  const author = message.author ?? game.users?.get?.(message.user?.id ?? message.user);
  if (!author) return false;
  if (author.isGM) return true;
  const speaker = game.actors?.get?.(speakerActorId(message));
  return !!speaker?.testUserPermission?.(author, "OWNER");
}

async function onCreateMessage(message) {
  if (!_active() || !isAuthority() || !_automation() || !game.combat?.started) return;
  if (SEEN.has(message.id)) return;
  SEEN.add(message.id);
  if (SEEN.size > 400) SEEN.delete(SEEN.values().next().value);
  const solos = [...game.combat.combatants].filter((c) => c.actor && isSolo(c.actor));
  if (!solos.length) return;

  await useOfAbility(message, solos);

  if (!ctxOf(message) || !authorVouches(message)) return;
  await diceSettled(message);
  const seen = new Set();
  for (const c of solos) {
    if (seen.has(c.actor.uuid)) continue;
    seen.add(c.actor.uuid);
    const event = eventFromMessage(message, c.actor);
    if (event) await decideFor(c.actor, event);
  }
}

/**
 * A solo used one of its abilities (its own chat card, spoken as itself): a
 * recharge starts (or the GM is told it was not ready), and the states it
 * sets switch on. The saves and damage that follow carry the same origin and
 * are refused here by their type, as is anyone else speaking.
 */
async function useOfAbility(message, solos) {
  const origin = originUuid(message);
  const type = ctxOf(message)?.type;
  if (!origin || type === "damage-roll" || type === "saving-throw" || type === "damage-taken") return;
  const combatant = solos.find((c) => origin.startsWith(c.actor.uuid + ".") && (message.speaker?.token ? message.speaker.token === c.tokenId : speakerActorId(message) === c.actor.id));
  if (!combatant) return;
  const item = fromUuidSync?.(origin);
  if (!item) return;
  const profile = profileOf(combatant.actor);
  const ability = abilityFor(profile, item.name);
  if (!ability) return;
  if (ability.sets.length) {
    const key = currentTurnKey(combatant.combat);
    await mutateLive(combatant, (live) => statesAfterUse(profile, live, item.name, key));
  }
  if (ability.recharge) {
    const entry = liveOf(combatant).recharge[ability.id];
    if (entry) {
      // The authority can be the stream login when no other GM is on: the toast is the GMs' only.
      if (seesTruth()) ui.notifications?.warn(L("GLSOLO.notify.notReady", { name: item.name, n: roundsLeft(entry, combatant.combat?.round ?? 0) }));
      await whisperGMs(combatant.actor, L("GLSOLO.chat.notReady", { name: item.name, n: roundsLeft(entry, combatant.combat?.round ?? 0) }));
    } else {
      await rollRecharge(combatant, ability.id);
    }
  }
}

/* ── Authority: conditions ──────────────────────────────────────────── */

async function onCreateItem(item) {
  if (!_active() || !isAuthority() || !_automation()) return;
  if (item?.type !== "condition") return;
  const actor = item.parent;
  if (!actor || !isSolo(actor) || !combatantsOf(actor).length) return;
  const event = { kind: "condition", slug: item.slug ?? slug(item.name), key: `cond:${item.id}`, note: L("GLSOLO.log.condition", { name: item.name }) };
  try {
    await decideFor(actor, event);
  } catch (error) {
    warn("pf2e-solo | could not judge a condition", error);
  }
}

/* ── Install ─────────────────────────────────────────────────────────── */

export function installDetect({ active, automation }) {
  _active = active;
  _automation = automation;
  try {
    registerWrapper(DAMAGE_TARGET, applyDamageWrapper, MIXED);
  } catch (error) {
    warn("pf2e-solo | could not wrap NPCPF2e#applyDamage", error);
  }
  Hooks.on("preUpdateActor", onPreUpdateActor);
  Hooks.on("updateActor", (...a) => { onUpdateActor(...a).catch((e) => warn("pf2e-solo | update", e)); });
  Hooks.on("createChatMessage", (m) => { onCreateMessage(m).catch((e) => warn("pf2e-solo | message", e)); });
  Hooks.on("createItem", (i) => { onCreateItem(i).catch((e) => warn("pf2e-solo | condition", e)); });
  Hooks.on("createCombatant", (c) => seed(c.actor));
}

export function readyDetect() {
  seedAll();
  document.addEventListener("click", noteClick, true);
  document.addEventListener("contextmenu", noteClick, true);
}

