/**
 * Trauma — finding the damage events that give one.
 *
 * Two clients, two jobs, the pattern hexcrawl uses for party moves:
 *
 *   DAMAGING client. PF2e's `ActorPF2e#applyDamage` is wrapped on characters
 *     to learn what the damage came from: the chat message the user just
 *     clicked (PF2e's damage buttons apply from a message), the degree it
 *     carries, and for a basic save the saver's own saving throw. PF2e then
 *     writes Hit Points with `actor.update(updates, { damageTaken })`; on
 *     `preUpdateActor`, on this client only, that update is TAGGED with
 *     `options.glTrauma = { hp, messageId, saveId, crit, critFailSave }`.
 *     A bar drag and a typed HP change are `applyDamage` too (`final: true`),
 *     so every road onto a character's Hit Points through PF2e is tagged.
 *
 *   ACTIVE GM (`updateActor`, the authority among the GMs who see the truth).
 *     The single writer. It acts only on an update carrying PF2e's
 *     `damageTaken`, reads the Hit Points before it from its own record of the
 *     character (the tag's `hp` only when it has none), and decides the
 *     Trauma there. A critical is trusted on a GM's word; a player's is
 *     re-derived from the chat message the tag names, which must be fresh,
 *     must name this character as the one hit (or as the saver), and may vouch
 *     for one Severe Blow per character only. Dropping to 0 needs no claim at
 *     all: the GM sees the Hit Points.
 *
 * The update's author (`userId` in the hook) is the server's, never the tag's.
 */

import { warn } from "../../core/const.mjs";
import { isAuthority } from "../../core/gm-authority.mjs";
import { MIXED, registerWrapper } from "../../core/wrapper.mjs";
import { CLICK_WINDOW_MS, MESSAGE_FRESH_MS, TAG } from "./constants.mjs";
import { traumaTrigger } from "./rules.mjs";
import { pcVitality } from "./vitality.mjs";

export const DAMAGE_TARGET = "CONFIG.PF2E.Actor.documentClasses.character.prototype.applyDamage";

let _active = () => false;
let _automation = () => true;
let _onEvent = async () => {};

const int = (v, d = 0) => {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? n : d;
};
const sourceHp = (actor) => int(actor?._source?.system?.attributes?.hp?.value ?? actor?.system?.attributes?.hp?.value, 0);

/* ── The message a damage application came from ─────────────────────────── */

let LAST_CLICK = null;

/** Capture-phase: the chat message a click (or right-click) landed in. */
export function noteClick(event) {
  const li = event?.target?.closest?.("[data-message-id]");
  if (li?.dataset?.messageId) LAST_CLICK = { messageId: li.dataset.messageId, at: Date.now() };
}

export function recentClickedMessage(now = Date.now()) {
  if (!LAST_CLICK || now - LAST_CLICK.at > CLICK_WINDOW_MS) return null;
  return globalThis.game?.messages?.get?.(LAST_CLICK.messageId) ?? null;
}

/**
 * The degree a damage application carries. `args.outcome` is what PF2e's
 * `applyDamageFromMessage` passes; the message's own context is the fallback.
 * A critical hit is a critical success that is not a save; a critically
 * failed save is a save's critical failure.
 */
export function correlateDamageDegree(args, message) {
  const outcome = args?.outcome ?? null;
  const ctx = message?.flags?.pf2e?.context;
  const isSave = ctx?.type === "saving-throw";
  if (outcome === "criticalSuccess" || outcome === "criticalFailure") {
    return { isCrit: outcome === "criticalSuccess" && !isSave, isCritFailSave: outcome === "criticalFailure" && isSave, linked: true };
  }
  const msgOutcome = ctx?.outcome ?? message?.flags?.pf2e?.strike?.outcome ?? null;
  if (isSave) return { isCrit: false, isCritFailSave: msgOutcome === "criticalFailure", linked: !!msgOutcome };
  const rollCrit = message?.rolls?.some?.((r) => r?.options?.degreeOfSuccess === 3) ?? false;
  if (msgOutcome === "criticalSuccess" || rollCrit) return { isCrit: true, isCritFailSave: false, linked: true };
  return { isCrit: false, isCritFailSave: false, linked: false };
}

/**
 * Positive evidence that a message is about this actor: the saver of a save,
 * the target of an attack or damage roll, or the actor PF2e applied it to.
 */
export function messageAppliesToActor(msg, actorUuid) {
  if (!msg || !actorUuid) return false;
  const matches = (ref) => {
    if (!ref) return false;
    const u = typeof ref === "string" ? ref : ref.uuid ?? ref.id ?? null;
    return !!u && (u === actorUuid || `Actor.${u}` === actorUuid);
  };
  const ctx = msg.flags?.pf2e?.context;
  if (ctx && typeof ctx === "object") {
    if (ctx.type === "saving-throw" && matches(ctx.actor)) return true;
    if (matches(ctx.target?.actor)) return true;
  }
  return matches(msg.flags?.pf2e?.appliedDamage?.uuid);
}

/** How many recent messages are searched for a save. */
const LINKED_SAVE_SCAN = 100;

const originOf = (msg) => {
  const o = msg?.flags?.pf2e?.origin;
  return o && typeof o.uuid === "string" && o.uuid ? o : null;
};

/**
 * The saver's own saving throw a basic-save damage card is applied against.
 * PF2e does not link the two: the card is a `damage-roll` with
 * `sourceType: "save"` and no outcome, and the save is its own message. They
 * share the item that caused both (`flags.pf2e.origin.uuid`, and a spell's
 * `castRank`). The save that counts names this actor as the saver, has that
 * origin, was posted within MESSAGE_FRESH_MS of the card (the closest wins),
 * and was authored by a GM or an owner of the actor.
 */
export function linkedSaveFor(damageMsg, actorUuid, { messages = null, actor = null } = {}) {
  const ctx = damageMsg?.flags?.pf2e?.context;
  if (!actorUuid || ctx?.type !== "damage-roll" || ctx.sourceType !== "save") return null;
  const origin = originOf(damageMsg);
  if (!origin) return null;
  const list = Array.isArray(messages) ? messages : globalThis.game?.messages?.contents ?? [];
  const at = Number(damageMsg.timestamp) || Date.now();
  let best = null, bestGap = Infinity;
  for (let i = list.length - 1; i >= 0 && i >= list.length - LINKED_SAVE_SCAN; i--) {
    const m = list[i];
    if (!m || m === damageMsg || (m.id && m.id === damageMsg.id)) continue;
    if (m.flags?.pf2e?.context?.type !== "saving-throw") continue;
    const o = originOf(m);
    if (!o || o.uuid !== origin.uuid) continue;
    if (o.castRank != null && origin.castRank != null && Number(o.castRank) !== Number(origin.castRank)) continue;
    if (!messageAppliesToActor(m, actorUuid)) continue;
    const author = m.author ?? null;
    if (author && !author.isGM && actor?.testUserPermission && !actor.testUserPermission(author, "OWNER")) continue;
    const gap = Math.abs((Number(m.timestamp) || at) - at);
    if (gap > MESSAGE_FRESH_MS || gap >= bestGap) continue;
    best = m;
    bestGap = gap;
  }
  return best;
}

/** What the damaging client knows about one application. */
export function tagFor(actor, args, msg) {
  let corr = correlateDamageDegree(args, msg);
  let saveId = null;
  if (!(corr.isCrit || corr.isCritFailSave) && msg) {
    const save = linkedSaveFor(msg, actor?.uuid, { actor });
    if (save) {
      corr = correlateDamageDegree({}, save);
      saveId = save.id ?? null;
    }
  }
  return { messageId: msg?.id ?? null, saveId, crit: !!corr.isCrit, critFailSave: !!corr.isCritFailSave };
}

/* ── Damaging client ─────────────────────────────────────────────────────── */

/** The application in flight per actor, by uuid: PF2e's own update follows
 *  inside it. Never by instance: a chat card's apply runs on a contextual clone
 *  (`getContextualClone`), and the update's hook is handed the stored actor. */
const IN_FLIGHT = new Map();
/* Applications to one actor run one after another, so two overlapping ones
   (two cards applied at once) cannot hand each other their tags. */
const QUEUE = new Map();

async function applyDamageWrapper(wrapped, args = {}, ...rest) {
  const actor = this;
  if (!_active() || actor?.type !== "character") return wrapped(args, ...rest);
  let tag = null;
  try {
    tag = tagFor(actor, args, recentClickedMessage());
  } catch (error) {
    warn("trauma | could not read the damage's message", error);
  }
  const key = actor.uuid;
  const run = (QUEUE.get(key) ?? Promise.resolve()).catch(() => {}).then(async () => {
    IN_FLIGHT.set(key, [tag]);
    try {
      return await wrapped(args, ...rest);
    } finally {
      IN_FLIGHT.delete(key);
    }
  });
  QUEUE.set(key, run);
  run.catch(() => {}).finally(() => { if (QUEUE.get(key) === run) QUEUE.delete(key); });
  return run;
}

/** Tag PF2e's damage update on the client that makes it. */
export function onPreUpdateActor(actor, changes, options, userId) {
  if (!_active() || actor?.type !== "character" || !options || typeof options.damageTaken !== "number") return;
  if (userId && userId !== globalThis.game?.user?.id) return;
  const stack = IN_FLIGHT.get(actor.uuid);
  const tag = stack?.length ? stack[stack.length - 1] : null;
  options[TAG] = { ...(tag ?? { messageId: null, saveId: null, crit: false, critFailSave: false }), hp: sourceHp(actor) };
}

/* ── Active GM ───────────────────────────────────────────────────────────── */

/** Each character's stored Hit Points as this client last saw them, by uuid (the authority's record). */
const SHADOW = new Map();
/** `${messageId}:${actorUuid}` keys that already vouched for a Severe Blow. */
const CONSUMED = new Set();

export function seedShadow(actor) {
  if (actor?.type === "character" && actor.uuid) SHADOW.set(actor.uuid, sourceHp(actor));
}

export function seedAll() {
  for (const a of globalThis.game?.actors ?? []) seedShadow(a);
  for (const tok of globalThis.canvas?.scene?.tokens ?? []) if (!tok?.actorLink) seedShadow(tok.actor);
}

/**
 * Is a player's claim of a critical true? Re-derived from the message the tag
 * names, never from the tag's own flags.
 */
export function verifyCritical(actor, tag, { messages = null, now = Date.now(), consumed = CONSUMED } = {}) {
  const id = tag?.messageId;
  if (!id || !actor?.uuid) return false;
  const key = `${id}:${actor.uuid}`;
  if (consumed.has(key)) return false;
  const list = Array.isArray(messages) ? messages : null;
  const msg = (list ? list.find((m) => m?.id === id) : globalThis.game?.messages?.get?.(id)) ?? null;
  if (!msg) return false;
  if (msg.timestamp && now - Number(msg.timestamp) > MESSAGE_FRESH_MS) return false;
  let ok = false, saveKey = null;
  if (messageAppliesToActor(msg, actor.uuid)) {
    const c = correlateDamageDegree({}, msg);
    ok = c.isCrit || c.isCritFailSave;
  }
  /* a targeted basic-save damage card names the patient and carries no degree: the save does */
  if (!ok) {
    const save = linkedSaveFor(msg, actor.uuid, { actor, messages: list });
    saveKey = save ? `${save.id}:${actor.uuid}` : null;
    ok = !!save && !consumed.has(saveKey) && correlateDamageDegree({}, save).isCritFailSave;
  }
  if (ok) {
    consumed.add(key);
    if (saveKey) consumed.add(saveKey);
  }
  return ok;
}

/**
 * The authority's decision for one update, pure but for `verify`. Null when
 * no Trauma comes of it.
 */
export function decide({ actor, oldHp, newHp, senderIsGM, tag, verify = verifyCritical }) {
  const v = pcVitality(actor);
  if (!v) return null;
  if (int(oldHp, 0) <= int(newHp, 0)) return null;
  const claimed = !!(tag?.crit || tag?.critFailSave);
  const critical = claimed && (senderIsGM ? true : verify(actor, tag));
  return traumaTrigger({ oldHp, newHp, base: v.base, critical });
}

export function onUpdateActor(actor, changes, options, userId) {
  if (!_active() || actor?.type !== "character") return;
  const hpChange = changes?.system?.attributes?.hp?.value;
  if (hpChange === undefined) return;
  /* Every client keeps the record, so a GM who becomes the authority mid-session has one. */
  const newHp = Math.max(0, int(hpChange, 0));
  const recorded = SHADOW.get(actor.uuid);
  SHADOW.set(actor.uuid, newHp);
  if (!isAuthority() || !_automation()) return;
  /* PF2e's Undo sets damageTaken too: taking back healing is not a fresh hit */
  if (!options || typeof options.damageTaken !== "number" || options.damageTaken <= 0 || options.damageUndo) return;
  const tag = options[TAG] && typeof options[TAG] === "object" ? options[TAG] : null;
  /* The tag's `hp` is a claim; it is used only where the authority has no record, and never above the maximum. */
  const oldHp = recorded ?? Math.min(Math.max(newHp, int(tag?.hp, newHp)), pcVitality(actor)?.base ?? newHp);
  const sender = globalThis.game?.users?.get?.(userId) ?? null;
  let reason = null;
  try {
    reason = decide({ actor, oldHp, newHp, senderIsGM: !!sender?.isGM, tag });
  } catch (error) {
    warn("trauma | could not judge a damage event", error);
  }
  if (reason) _onEvent(actor, reason).catch((error) => warn("trauma | could not record a Trauma", error));
}

/**
 * Install the wrapper and the hooks. `active` is the feature running;
 * `automation` the `trauma.automation` setting (off, the record of Hit Points
 * is still kept, so switching it back on judges from the truth);
 * `onEvent(actor, reason)` writes the Trauma (store.mjs).
 */
export function installDamage({ active, automation = () => true, onEvent }) {
  _active = active;
  _automation = automation;
  _onEvent = onEvent;
  try {
    registerWrapper(DAMAGE_TARGET, applyDamageWrapper, MIXED);
  } catch (error) {
    warn("trauma | could not wrap CharacterPF2e#applyDamage", error);
  }
  Hooks.on("preUpdateActor", onPreUpdateActor);
  Hooks.on("updateActor", onUpdateActor);
  Hooks.on("createActor", seedShadow);
}

export function readyDamage() {
  seedAll();
  document.addEventListener("click", noteClick, true);
  document.addEventListener("contextmenu", noteClick, true);
}
