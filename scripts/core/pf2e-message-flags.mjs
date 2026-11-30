/**
 * The two facts a PF2e message carries from the moment it is created, for every feature that reads
 * a roll after the fact: the targets its author had (PF2e keeps one) and the encounter turn it was
 * made in.
 *
 * They describe the message, not how one feature draws it, so they are written while ANY reader of
 * them is on: Chat Cards (Target Rows, Turn Groups) and the stream's Roll Cards (Target Rows). A
 * table that keeps PF2e's own chat log still gets Target Rows on the stream. The hook is bound once
 * however many features ask (`bindCreationFlags` latches), and written only by the creating user, on
 * their own message, before it is stored (`updateSource`), so it costs no extra update.
 *
 * The keys keep the `cc.` prefix they were first written under: worlds already store them.
 */

import { SUITE_ID } from "./const.mjs";

export const CREATION_FLAGS = Object.freeze({
  /** `[{ token, actor }]` uuids: the author's targets when the message was created. */
  targets: "cc.targets",
  /** `{ combat, round, turn }`: the encounter turn the message was created in. */
  turn: "cc.turn"
});

/** The context types a target list is recorded for. */
export const RECORDED_TYPES = Object.freeze(new Set(["attack-roll", "spell-attack-roll", "damage-roll", "spell-cast", "skill-check", "check"]));

/** A suite flag under either shape a dotted key reaches the document in (nested, or the literal key). */
function carried(data, key) {
  const own = data?.flags?.[SUITE_ID];
  if (!own || typeof own !== "object") return false;
  if (key in own && own[key] != null) return true;
  let at = own;
  for (const part of key.split(".")) { at = at?.[part]; if (at === undefined) return false; }
  return at != null;
}

/** `preCreateChatMessage`: record the author's targets and the encounter turn on their own message. */
export function recordCreationFlags(doc, data, _options, userId) {
  if (userId !== game.user?.id) return;
  const type = data?.flags?.pf2e?.context?.type ?? doc?.flags?.pf2e?.context?.type ?? null;
  const update = {};
  if (RECORDED_TYPES.has(type) && !carried(data, CREATION_FLAGS.targets)) {
    const targets = [...(game.user.targets ?? [])]
      .map((tok) => ({ token: tok.document?.uuid, actor: tok.actor?.uuid ?? null }))
      .filter((x) => x.token);
    if (targets.length) update[`flags.${SUITE_ID}.${CREATION_FLAGS.targets}`] = targets;
  }
  const combat = game.combat;
  if (combat?.started && !carried(data, CREATION_FLAGS.turn)) {
    update[`flags.${SUITE_ID}.${CREATION_FLAGS.turn}`] = { combat: combat.id, round: combat.round, turn: combat.turn };
  }
  if (Object.keys(update).length) doc.updateSource(update);
}

let bound = false;

/** Binds the writer once, whichever feature asks first. PF2e only. */
export function bindCreationFlags() {
  if (bound || game.system?.id !== "pf2e") return;
  bound = true;
  Hooks.on("preCreateChatMessage", recordCreationFlags);
}
