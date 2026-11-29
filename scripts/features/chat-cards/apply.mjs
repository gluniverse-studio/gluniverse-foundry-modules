/**
 * Chat Cards — applying a damage card to one Target Row, and taking it back.
 *
 * PF2e applies damage from a chat card only to the user's selected tokens
 * (`applyDamageFromMessage`, behind its own `applyDamage` button), and its helpers are internal:
 * the ephemeral effects, the contextual clone, the shield-block request and the IWR pass cannot be
 * called from outside. Rewriting that path would be a lookalike that drifts from the system's own
 * damage on the next release. So a row presses PF2e's OWN button, with the multiplier its save
 * earned, while `game.user.getActiveTokens` answers with that row's token. PF2e reads the
 * selection once, synchronously, before its first await, so the override is restored the moment
 * the click returns; nothing else on the client can observe it.
 *
 * The "damage taken" message PF2e posts is tagged (`cc.appliedFrom`) in `preCreateChatMessage` from
 * the pending apply, so the card can show the row as applied and Undo can press that message's own
 * `revertDamage` button. Nothing is stored on the damage card itself: a player applying to their own
 * token could not write to the GM's message anyway.
 */

import { SUITE_ID } from "../../core/const.mjs";
import { PREFIX, ownFlag } from "./constants.mjs";

export const APPLIED_FLAG = `${PREFIX}appliedFrom`;

/** The apply in flight on this client: tagged onto the next applied-damage message it creates. */
let pending = null;

const messageLi = (id) => document.querySelector(`#chat [data-message-id="${id}"]`)
  ?? document.querySelector(`.chat-log [data-message-id="${id}"]`)
  ?? document.querySelector(`[data-message-id="${id}"]`);

/** PF2e's own applyDamage button on a card (moved into our strip slot, hidden or not). */
function pf2eApplyButton(li, rollIndex = 0) {
  const buttons = [...(li?.querySelectorAll?.('button[data-action="applyDamage"]') ?? [])];
  return buttons.find((b) => Number(b.closest("[data-roll-index]")?.dataset.rollIndex ?? 0) === rollIndex) ?? buttons[0] ?? null;
}

/**
 * Applies `message`'s damage to one token, multiplied as its save earned. Resolves once PF2e has
 * applied it (or refused). `multiplier` follows PF2e's convention: negative heals.
 */
export async function applyToToken(message, tokenDoc, { multiplier = 1, amount = null, key = null } = {}) {
  // PF2e's getActiveTokens answers with TokenDocuments (UserPF2e), and applyDamageFromMessage reads
  // `flags.pf2e.troop` off each one: a placeable throws there. The token must be on the canvas.
  if (!tokenDoc?.object || !message) return { ok: false, reason: "token" };
  if (multiplier === 0) return { ok: true, skipped: true };
  const li = messageLi(message.id);
  const button = pf2eApplyButton(li);
  if (!button) return { ok: false, reason: "button" };

  const user = game.user;
  const own = Object.prototype.hasOwnProperty.call(user, "getActiveTokens");
  const before = user.getActiveTokens;
  const was = button.dataset.multiplier;
  pending = { message: message.id, key: key ?? tokenDoc.uuid, amount, at: Date.now() };
  let settled;
  const done = new Promise((resolve) => { settled = resolve; });
  pending.resolve = settled;
  try {
    user.getActiveTokens = () => [tokenDoc];
    button.dataset.multiplier = String(multiplier);
    button.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  } finally {
    if (own) user.getActiveTokens = before; else delete user.getActiveTokens;
    if (was === undefined) delete button.dataset.multiplier; else button.dataset.multiplier = was;
  }
  // PF2e posts its applied-damage message when it is done; give up waiting after a few seconds.
  const timeout = new Promise((resolve) => setTimeout(() => resolve({ ok: true, untracked: true }), 6000));
  const result = await Promise.race([done, timeout]);
  if (pending?.resolve === settled) pending = null;
  return result;
}

/** `preCreateChatMessage`: tag PF2e's applied-damage message with the card and row it came from. */
export function tagApplied(doc, data, _options, userId) {
  if (!pending || userId !== game.user?.id) return;
  const applied = data?.flags?.pf2e?.appliedDamage ?? doc?.flags?.pf2e?.appliedDamage;
  if (!applied) return;
  const tag = { message: pending.message, key: pending.key, amount: pending.amount };
  doc.updateSource({ [`flags.${SUITE_ID}.${APPLIED_FLAG}`]: tag });
  const resolve = pending.resolve;
  pending = null;
  resolve?.({ ok: true });
}

/** `{ [rowKey]: { amount, appliedMessage } }` for a card, read from the log. Reverted applies are gone. */
export function appliedFor(cardId) {
  const out = {};
  for (const m of game.messages ?? []) {
    const tag = ownFlag(m, SUITE_ID, APPLIED_FLAG);
    if (!tag || tag.message !== cardId) continue;
    if (m.flags?.pf2e?.appliedDamage?.isReverted) { delete out[tag.key]; continue; }
    out[tag.key] = { amount: tag.amount ?? null, appliedMessage: m.id };
  }
  return out;
}

/** Whether a message is an applied-damage message this feature folded into a card's row. */
export const isFoldedApply = (message) => !!ownFlag(message, SUITE_ID, APPLIED_FLAG);

/** Takes an applied row back by pressing PF2e's own Revert on the applied-damage message. */
export async function undoApplied(appliedMessageId) {
  const li = messageLi(appliedMessageId);
  const button = li?.querySelector?.('button[data-action="revertDamage"]');
  if (!button) return false;
  button.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  return true;
}
